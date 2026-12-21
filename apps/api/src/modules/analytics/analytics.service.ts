import mongoose from 'mongoose';
import type { Redis } from 'ioredis';
import type {
  AnalyticsOverviewResponse,
  AnalyticsQuery,
  HotspotItem,
  HotspotsQuery,
  HotspotsResponse,
  IssueCategory,
  IssueSeverity,
  PolicyActor,
  PublicSummaryResponse,
} from '@civicconnect/shared';
import { forbidden } from '../../lib/errors.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { IssueModel } from '../issues/issue.model.js';

const CACHE_TTL_SEC = 180;
const memoryCache = new Map<string, { raw: string; expiresAt: number }>();

export function clearAnalyticsCache(): void {
  memoryCache.clear();
}

async function readCache<T>(key: string, redisClient?: Redis | null): Promise<T | null> {
  if (redisClient && redisClient.status === 'ready') {
    const raw = await redisClient.get(key);
    if (raw) return JSON.parse(raw) as T;
    return null;
  }
  const hit = memoryCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return JSON.parse(hit.raw) as T;
  }
  return null;
}

async function writeCache(
  key: string,
  value: unknown,
  redisClient?: Redis | null,
  ttlSec: number = CACHE_TTL_SEC,
): Promise<void> {
  const raw = JSON.stringify(value);
  if (redisClient && redisClient.status === 'ready') {
    await redisClient.set(key, raw, 'EX', ttlSec);
    return;
  }
  memoryCache.set(key, { raw, expiresAt: Date.now() + ttlSec * 1000 });
}

export function buildHotspotsPipeline(params: {
  match: Record<string, unknown>;
  cellDeg: number;
  limit: number;
}): mongoose.PipelineStage[] {
  return [
    { $match: params.match },
    {
      $group: {
        _id: {
          gx: {
            $floor: { $divide: [{ $arrayElemAt: ['$location.coordinates', 0] }, params.cellDeg] },
          },
          gy: {
            $floor: { $divide: [{ $arrayElemAt: ['$location.coordinates', 1] }, params.cellDeg] },
          },
        },
        avgLng: { $avg: { $arrayElemAt: ['$location.coordinates', 0] } },
        avgLat: { $avg: { $arrayElemAt: ['$location.coordinates', 1] } },
        state: { $first: '$address.state' },
        district: { $first: '$address.district' },
        city: { $first: '$address.city' },
        count: { $sum: 1 },
        avgPriority: { $avg: '$priorityScore' },
        dominantCategory: { $first: '$category' },
      },
    },
    { $sort: { count: -1, avgPriority: -1 } },
    { $limit: params.limit },
  ];
}

interface RawHotspotRow {
  _id: { gx: number; gy: number };
  avgLng: number;
  avgLat: number;
  state: string | null;
  district: string | null;
  city: string | null;
  count: number;
  avgPriority: number;
  dominantCategory: IssueCategory;
}

function mapHotspotRows(rows: RawHotspotRow[], cellDeg: number): HotspotItem[] {
  return rows.map((r) => ({
    id: `h:${cellDeg}:${r._id.gx}:${r._id.gy}`,
    center: [
      Math.round(r.avgLng * 1_000_000) / 1_000_000,
      Math.round(r.avgLat * 1_000_000) / 1_000_000,
    ],
    state: r.state ?? null,
    district: r.district ?? null,
    city: r.city ?? null,
    count: r.count,
    avgPriority: Math.round(r.avgPriority ?? 0),
    dominantCategory: r.dominantCategory,
  }));
}

export async function getHotspots(
  query: HotspotsQuery,
  redisClient?: Redis | null,
): Promise<HotspotsResponse> {
  const cacheKey = `analytics:hotspots:${query.state ?? 'all'}:${query.category ?? 'all'}:${query.days}:${query.cellDeg}:${query.limit}`;
  const hit = await readCache<HotspotItem[]>(cacheKey, redisClient);
  if (hit) {
    return {
      ok: true,
      days: query.days,
      cellDeg: query.cellDeg,
      items: hit,
      cached: true,
    };
  }

  const cutoff = new Date(Date.now() - query.days * 86_400_000);
  const match: Record<string, unknown> = {
    visibility: 'PUBLIC',
    createdAt: { $gte: cutoff },
    status: { $nin: ['REJECTED', 'DUPLICATE'] },
  };
  if (query.state) match['address.state'] = query.state;
  if (query.category) match.category = query.category;

  const rows = await IssueModel.aggregate<RawHotspotRow>(
    buildHotspotsPipeline({ match, cellDeg: query.cellDeg, limit: query.limit }),
  ).exec();
  const items = mapHotspotRows(rows, query.cellDeg);
  await writeCache(cacheKey, items, redisClient);

  return {
    ok: true,
    days: query.days,
    cellDeg: query.cellDeg,
    items,
    cached: false,
  };
}

export async function getPublicSummary(redisClient?: Redis | null): Promise<PublicSummaryResponse> {
  const cacheKey = 'analytics:public-summary';
  const hit = await readCache<Omit<PublicSummaryResponse, 'ok' | 'cached'>>(cacheKey, redisClient);
  if (hit) {
    return { ok: true, ...hit, cached: true };
  }

  const [issueStats, activeAuthorities, states] = await Promise.all([
    IssueModel.aggregate<{ _id: null; total: number; resolvedOrClosed: number }>([
      { $match: { visibility: 'PUBLIC' } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          resolvedOrClosed: {
            $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] },
          },
        },
      },
    ]).exec(),
    AuthorityModel.countDocuments({ onboardingStatus: 'ACTIVE' }).exec(),
    IssueModel.distinct('address.state', {
      visibility: 'PUBLIC',
      'address.state': { $ne: null },
    }).exec(),
  ]);

  const payload = {
    totalPublicIssues: issueStats[0]?.total ?? 0,
    resolvedOrClosed: issueStats[0]?.resolvedOrClosed ?? 0,
    activeAuthorities,
    statesCovered: states.length,
  };
  await writeCache(cacheKey, payload, redisClient);

  return { ok: true, ...payload, cached: false };
}

function buildScopedMatch(
  actor: PolicyActor,
  query: AnalyticsQuery,
): {
  level: 'NATIONAL' | 'STATE' | 'AUTHORITY';
  state: string | null;
  authorityId: string | null;
  match: Record<string, unknown>;
} {
  const cutoff = new Date(Date.now() - query.days * 86_400_000);
  const match: Record<string, unknown> = {
    visibility: 'PUBLIC',
    createdAt: { $gte: cutoff },
  };

  if (actor.role === 'DEPARTMENT_MANAGER') {
    if (!actor.authorityId || !mongoose.Types.ObjectId.isValid(actor.authorityId)) {
      throw forbidden('Manager account is missing a valid authority assignment');
    }
    match.authorityId = new mongoose.Types.ObjectId(actor.authorityId);
    return { level: 'AUTHORITY', state: null, authorityId: actor.authorityId, match };
  }

  if (actor.role === 'STATE_ADMIN') {
    if (!actor.state) {
      throw forbidden('State admin account is missing a state assignment');
    }
    match['address.state'] = actor.state;
    return { level: 'STATE', state: actor.state, authorityId: null, match };
  }

  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('You do not have permission to view analytics');
  }

  let state: string | null = null;
  let authorityId: string | null = null;
  if (query.state) {
    match['address.state'] = query.state;
    state = query.state;
  }
  if (query.authorityId && mongoose.Types.ObjectId.isValid(query.authorityId)) {
    match.authorityId = new mongoose.Types.ObjectId(query.authorityId);
    authorityId = query.authorityId;
  }

  return {
    level: authorityId ? 'AUTHORITY' : state ? 'STATE' : 'NATIONAL',
    state,
    authorityId,
    match,
  };
}

export async function getAdminAnalyticsOverview(
  actor: PolicyActor,
  query: AnalyticsQuery,
): Promise<AnalyticsOverviewResponse> {
  const scope = buildScopedMatch(actor, query);

  const [facet] = await IssueModel.aggregate<{
    kpis: {
      total: number;
      open: number;
      inProgress: number;
      resolved: number;
      closed: number;
      rejected: number;
      duplicate: number;
      slaAtRisk: number;
      slaOverdue: number;
      avgResolveMs: number | null;
    }[];
    monthlyTrend: { _id: string; reported: number; resolved: number }[];
    byCategory: { _id: IssueCategory; count: number; resolved: number }[];
    bySeverity: { _id: IssueSeverity; count: number }[];
    byState: { _id: string; count: number; resolved: number; overdue: number }[];
    byAuthority: {
      _id: mongoose.Types.ObjectId;
      count: number;
      resolved: number;
      overdue: number;
    }[];
  }>([
    { $match: scope.match },
    {
      $facet: {
        kpis: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              open: {
                $sum: {
                  $cond: [
                    {
                      $in: [
                        '$status',
                        ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'],
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              inProgress: { $sum: { $cond: [{ $eq: ['$status', 'IN_PROGRESS'] }, 1, 0] } },
              resolved: { $sum: { $cond: [{ $eq: ['$status', 'RESOLVED'] }, 1, 0] } },
              closed: { $sum: { $cond: [{ $eq: ['$status', 'CLOSED'] }, 1, 0] } },
              rejected: { $sum: { $cond: [{ $eq: ['$status', 'REJECTED'] }, 1, 0] } },
              duplicate: { $sum: { $cond: [{ $eq: ['$status', 'DUPLICATE'] }, 1, 0] } },
              slaAtRisk: { $sum: { $cond: [{ $eq: ['$slaState', 'AT_RISK'] }, 1, 0] } },
              slaOverdue: { $sum: { $cond: [{ $eq: ['$slaState', 'OVERDUE'] }, 1, 0] } },
              avgResolveMs: {
                $avg: {
                  $cond: [
                    { $ne: ['$resolvedAt', null] },
                    { $subtract: ['$resolvedAt', '$createdAt'] },
                    null,
                  ],
                },
              },
            },
          },
        ],
        monthlyTrend: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
              reported: { $sum: 1 },
              resolved: {
                $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] },
              },
            },
          },
          { $sort: { _id: 1 } },
        ],
        byCategory: [
          {
            $group: {
              _id: '$category',
              count: { $sum: 1 },
              resolved: {
                $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] },
              },
            },
          },
          { $sort: { count: -1 } },
        ],
        bySeverity: [
          {
            $group: {
              _id: '$severity',
              count: { $sum: 1 },
            },
          },
        ],
        byState: [
          { $match: { 'address.state': { $ne: null } } },
          {
            $group: {
              _id: '$address.state',
              count: { $sum: 1 },
              resolved: {
                $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] },
              },
              overdue: { $sum: { $cond: [{ $eq: ['$slaState', 'OVERDUE'] }, 1, 0] } },
            },
          },
          { $sort: { count: -1 } },
          { $limit: 20 },
        ],
        byAuthority: [
          { $match: { authorityId: { $ne: null } } },
          {
            $group: {
              _id: '$authorityId',
              count: { $sum: 1 },
              resolved: {
                $sum: { $cond: [{ $in: ['$status', ['RESOLVED', 'CLOSED']] }, 1, 0] },
              },
              overdue: { $sum: { $cond: [{ $eq: ['$slaState', 'OVERDUE'] }, 1, 0] } },
            },
          },
          { $sort: { count: -1 } },
          { $limit: 20 },
        ],
      },
    },
  ]).exec();

  const authIds = (facet?.byAuthority ?? []).map((a) => a._id);
  const [authDocs, hotspotRows] = await Promise.all([
    authIds.length > 0
      ? AuthorityModel.find({ _id: { $in: authIds } })
          .select('name')
          .lean()
          .exec()
      : Promise.resolve([]),
    IssueModel.aggregate<RawHotspotRow>(
      buildHotspotsPipeline({ match: scope.match, cellDeg: 0.01, limit: 10 }),
    ).exec(),
  ]);

  const authNameMap = new Map(authDocs.map((a) => [a._id.toString(), a.name]));
  const rawKpi = facet?.kpis[0];
  const total = rawKpi?.total ?? 0;
  const completed = (rawKpi?.resolved ?? 0) + (rawKpi?.closed ?? 0);
  const overdue = rawKpi?.slaOverdue ?? 0;

  return {
    ok: true,
    scope: {
      level: scope.level,
      state: scope.state,
      authorityId: scope.authorityId,
      days: query.days,
    },
    kpis: {
      total,
      open: rawKpi?.open ?? 0,
      inProgress: rawKpi?.inProgress ?? 0,
      resolved: rawKpi?.resolved ?? 0,
      closed: rawKpi?.closed ?? 0,
      rejected: rawKpi?.rejected ?? 0,
      duplicate: rawKpi?.duplicate ?? 0,
      slaAtRisk: rawKpi?.slaAtRisk ?? 0,
      slaOverdue: overdue,
      slaBreachRatePct: total > 0 ? Math.round((overdue / total) * 1000) / 10 : 0,
      resolutionRatePct: total > 0 ? Math.round((completed / total) * 1000) / 10 : 0,
      avgTimeToResolveHours:
        rawKpi?.avgResolveMs !== null && rawKpi?.avgResolveMs !== undefined
          ? Math.round((rawKpi.avgResolveMs / 3600_000) * 10) / 10
          : null,
    },
    monthlyTrend: (facet?.monthlyTrend ?? []).map((m) => ({
      month: m._id,
      reported: m.reported,
      resolved: m.resolved,
    })),
    byCategory: (facet?.byCategory ?? []).map((c) => ({
      category: c._id,
      count: c.count,
      resolved: c.resolved,
    })),
    bySeverity: (facet?.bySeverity ?? []).map((s) => ({
      severity: s._id,
      count: s.count,
    })),
    byState: (facet?.byState ?? []).map((st) => ({
      state: st._id,
      count: st.count,
      resolved: st.resolved,
      overdue: st.overdue,
    })),
    byAuthority: (facet?.byAuthority ?? []).map((a) => ({
      authorityId: a._id.toString(),
      name: authNameMap.get(a._id.toString()) ?? 'Unknown Authority',
      count: a.count,
      resolved: a.resolved,
      overdue: a.overdue,
      resolutionRatePct: a.count > 0 ? Math.round((a.resolved / a.count) * 1000) / 10 : 0,
    })),
    hotspots: mapHotspotRows(hotspotRows, 0.01),
  };
}

/**
 * RFC 4180 + Spreadsheet Formula Injection (CSV injection) neutralization.
 * Prefixes cells starting with =, +, -, @, \t, or \r with a single quote.
 */
export function escapeCsvCell(value: string | number | boolean | Date | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r']/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportAnalyticsCsv(
  actor: PolicyActor,
  query: AnalyticsQuery,
): Promise<string> {
  const scope = buildScopedMatch(actor, query);
  const docs = await IssueModel.find(scope.match)
    .sort({ createdAt: -1 })
    .limit(5000)
    .select(
      'publicId title category severity status slaState priorityScore affectedCount clusterSize address.state address.district address.city address.locality routingStatus departmentName createdAt resolvedAt closedAt',
    )
    .lean()
    .exec();

  const headers = [
    'publicId',
    'title',
    'category',
    'severity',
    'status',
    'slaState',
    'priorityScore',
    'affectedCount',
    'clusterSize',
    'state',
    'district',
    'city',
    'locality',
    'routingStatus',
    'departmentName',
    'createdAt',
    'resolvedAt',
    'closedAt',
  ];

  const lines = [headers.join(',')];
  for (const d of docs) {
    lines.push(
      [
        d.publicId,
        d.title,
        d.category,
        d.severity,
        d.status,
        d.slaState,
        d.priorityScore,
        d.affectedCount,
        d.clusterSize ?? 1,
        d.address?.state ?? '',
        d.address?.district ?? '',
        d.address?.city ?? '',
        d.address?.locality ?? '',
        d.routingStatus,
        d.departmentName ?? '',
        d.createdAt,
        d.resolvedAt ?? '',
        d.closedAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
