import mongoose from 'mongoose';
import {
  can,
  getAllowedTransitionsForRole,
  MAX_REOPEN_COUNT,
  parseBboxString,
  REOPEN_WINDOW_DAYS,
  type AllowedTransitionSummary,
  type AuthorityPublicSummary,
  type CreateIssueInput,
  type IssueCategory,
  type IssueHistoryEntry,
  type ListIssuesQuery,
  type MapClusterFeature,
  type MapIssuesQuery,
  type MapIssuesResponse,
  type MapPointFeature,
  type NearbyIssueItem,
  type NearbyIssuesQuery,
  type NearbyIssuesResponse,
  type PolicyActor,
  type PublicIssueDetail,
  type PublicIssueSummary,
} from '@civicconnect/shared';
import { hashSha256 } from '../../lib/crypto.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { recordAuditEvent } from '../audit/auditLog.repository.js';
import { AuthorityModel } from '../authorities/authority.model.js';
import { toAuthorityPublicSummary } from '../authorities/authority.service.js';
import { resolveLocationAndAuthority } from '../geo/geo.service.js';
import { getScoringConfig } from '../config/scoringConfig.service.js';
import { findDuplicateCandidates } from './duplicate.service.js';
import { nextIssuePublicId } from './counter.model.js';
import { IssueModel, type IssueDocument } from './issue.model.js';
import { IssueHistoryModel, type IssueHistoryDocument } from './issueHistory.model.js';
import { computePriorityScore } from './priority.service.js';
import { UpvoteModel } from './upvote.model.js';
import { communityResults } from './community.service.js';
import {
  findAuthorityManagerIds,
  type NotificationDispatcher,
} from '../notifications/notification.service.js';

export function toPublicSummary(
  doc: IssueDocument,
  authorityMap: Map<string, AuthorityPublicSummary>,
): PublicIssueSummary {
  const authId = doc.authorityId ? doc.authorityId.toString() : null;
  return {
    id: doc._id.toString(),
    publicId: doc.publicId,
    title: doc.title,
    description: doc.description,
    category: doc.category,
    severity: doc.severity,
    status: doc.status,
    location: {
      type: 'Point',
      coordinates: [doc.location?.coordinates[0] ?? 0, doc.location?.coordinates[1] ?? 0],
    },
    address: {
      state: doc.address?.state ?? null,
      district: doc.address?.district ?? null,
      city: doc.address?.city ?? null,
      locality: doc.address?.locality ?? null,
      pincode: doc.address?.pincode ?? null,
    },
    images: doc.images.map((img) => ({
      url: img.url,
      thumbUrl: img.thumbUrl,
    })),
    routingStatus: doc.routingStatus,
    authority: authId ? (authorityMap.get(authId) ?? null) : null,
    departmentName: doc.departmentName ?? null,
    reporter: {
      displayName: doc.anonymousDisplay ? 'Anonymous' : doc.reporterFirstName,
      isAnonymous: doc.anonymousDisplay,
    },
    affectedCount: doc.affectedCount,
    priorityScore: doc.priorityScore,
    priorityBreakdown: {
      severity: doc.priorityBreakdown?.severity ?? 50,
      impact: doc.priorityBreakdown?.impact ?? 50,
      affected: doc.priorityBreakdown?.affected ?? 25,
      time: doc.priorityBreakdown?.time ?? 0,
      score: doc.priorityBreakdown?.score ?? doc.priorityScore,
    },
    clusterSize: doc.clusterSize ?? 1,
    slaDueAt: doc.slaDueAt ? doc.slaDueAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toHistoryEntry(doc: IssueHistoryDocument): IssueHistoryEntry {
  return {
    id: doc._id.toString(),
    from: doc.from ?? null,
    to: doc.to,
    actorRole: doc.actorRole,
    remarks: doc.remarks ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function buildAuthorityMap(
  docs: IssueDocument[],
): Promise<Map<string, AuthorityPublicSummary>> {
  const authIds = [
    ...new Set(docs.map((d) => d.authorityId?.toString()).filter((v): v is string => Boolean(v))),
  ];
  const map = new Map<string, AuthorityPublicSummary>();
  if (authIds.length === 0) return map;

  const authorities = await AuthorityModel.find({
    _id: { $in: authIds.map((id) => new mongoose.Types.ObjectId(id)) },
  }).exec();
  for (const auth of authorities) {
    map.set(auth._id.toString(), toAuthorityPublicSummary(auth));
  }
  return map;
}

export async function createIssue(
  actor: PolicyActor & { name: string },
  input: CreateIssueInput,
  ip: string,
  notifier?: NotificationDispatcher,
): Promise<PublicIssueDetail> {
  if (!can(actor, 'issue:create')) {
    throw forbidden('Please verify your email before reporting an issue');
  }

  for (const img of input.images) {
    const segments = img.objectKey.split('/');
    if (segments[0] !== 'issues' || segments[2] !== actor.id) {
      throw forbidden('Image attachment does not belong to current user');
    }
  }

  const [lng, lat] = input.coordinates;
  const resolution = await resolveLocationAndAuthority({
    lng,
    lat,
    category: input.category,
  });

  const activeAuthority =
    resolution.routing.status === 'AUTHORITY_ACTIVE' ? resolution.routing.authority : null;
  const [scoringConfig, possibleDuplicates, policy] = await Promise.all([
    getScoringConfig(),
    findDuplicateCandidates({
      title: input.title,
      description: input.description,
      category: input.category,
      coordinates: [lng, lat],
    }),
    activeAuthority ? AuthorityModel.findById(activeAuthority.id).select('slaRules').exec() : null,
  ]);

  const slaHours =
    policy?.slaRules.find(
      (rule) => rule.category === input.category && rule.severity === input.severity,
    )?.hours ??
    activeAuthority?.defaultSlaHours ??
    scoringConfig.defaultSlaHoursBySeverity[input.severity] ??
    72;
  const slaDueAt = activeAuthority ? new Date(Date.now() + slaHours * 3600_000) : null;

  const createdAt = new Date();
  const priorityBreakdown = computePriorityScore(
    {
      severity: input.severity,
      category: input.category,
      affectedCount: 1,
      createdAt,
      slaDueAt,
    },
    scoringConfig,
    createdAt,
  );
  const reporterFirstName = actor.name.trim().split(/\s+/)[0] || 'Citizen';
  const publicId = await nextIssuePublicId();

  const issue = await IssueModel.create({
    publicId,
    title: input.title,
    description: input.description,
    category: input.category,
    severity: input.severity,
    location: { type: 'Point', coordinates: [lng, lat] },
    locationAccuracyM: input.locationAccuracyM ?? null,
    locationSource: input.locationSource,
    address: {
      state: resolution.jurisdiction.state?.name ?? null,
      district: resolution.jurisdiction.district?.name ?? null,
      city: resolution.jurisdiction.city?.name ?? null,
      locality: input.address.locality?.trim() || null,
      pincode: input.address.pincode?.trim() || null,
    },
    geoUnitRefs: {
      stateId: resolution.jurisdiction.state
        ? new mongoose.Types.ObjectId(resolution.jurisdiction.state.id)
        : null,
      districtId: resolution.jurisdiction.district
        ? new mongoose.Types.ObjectId(resolution.jurisdiction.district.id)
        : null,
      cityId: resolution.jurisdiction.city
        ? new mongoose.Types.ObjectId(resolution.jurisdiction.city.id)
        : null,
      wardId: resolution.jurisdiction.ward
        ? new mongoose.Types.ObjectId(resolution.jurisdiction.ward.id)
        : null,
    },
    images: input.images.map((img) => ({
      objectKey: img.objectKey,
      url: img.url,
      thumbUrl: img.thumbUrl,
      exifPresent: img.exifPresent,
      takenAt: img.takenAt ? new Date(img.takenAt) : null,
    })),
    status: 'SUBMITTED',
    priorityScore: priorityBreakdown.score,
    priorityBreakdown,
    affectedCount: 1,
    clusterSize: 1,
    possibleDuplicates,
    reportedBy: new mongoose.Types.ObjectId(actor.id),
    reporterFirstName,
    anonymousDisplay: input.anonymousDisplay,
    routingStatus: resolution.routing.status,
    authorityId: activeAuthority ? new mongoose.Types.ObjectId(activeAuthority.id) : null,
    departmentId: resolution.routing.department
      ? new mongoose.Types.ObjectId(resolution.routing.department.id)
      : null,
    departmentName: resolution.routing.department?.name ?? null,
    slaDueAt,
    visibility: 'PUBLIC',
  });

  const historyRow = await IssueHistoryModel.create({
    issueId: issue._id,
    actorId: new mongoose.Types.ObjectId(actor.id),
    actorRole: actor.role,
    from: null,
    to: 'SUBMITTED',
    remarks: activeAuthority
      ? `Submitted and routed to ${activeAuthority.name}`
      : 'Submitted as public report (no local authority onboarded yet)',
  });

  await recordAuditEvent({
    actorId: actor.id,
    action: 'ISSUE_CREATED',
    targetType: 'Issue',
    targetId: issue._id.toString(),
    after: {
      publicId: issue.publicId,
      category: issue.category,
      routingStatus: issue.routingStatus,
    },
    ipHash: hashSha256(ip),
  });

  const authMap = new Map<string, AuthorityPublicSummary>();
  if (activeAuthority) {
    authMap.set(activeAuthority.id, activeAuthority);
  }

  if (notifier) {
    const managerIds = activeAuthority ? await findAuthorityManagerIds(activeAuthority.id) : [];
    const recipients = [actor.id, ...managerIds];
    await notifier.dispatch({
      recipientUserIds: recipients,
      issueId: issue._id.toString(),
      issuePublicId: issue.publicId,
      type: 'issue.submitted',
      title: `Issue Submitted: ${issue.publicId}`,
      body: activeAuthority
        ? `"${issue.title}" was submitted and routed to ${activeAuthority.name}.`
        : `"${issue.title}" was recorded publicly (no local authority onboarded yet).`,
      sendEmail: true,
      rooms: activeAuthority ? [`authority:${activeAuthority.id}`] : [],
    });
  }

  return buildIssueDetailFromParts(issue, authMap, [historyRow], actor);
}

export function buildIssueDetailFromParts(
  doc: IssueDocument,
  authMap: Map<string, AuthorityPublicSummary>,
  historyDocs: IssueHistoryDocument[],
  viewer?: PolicyActor | null,
  extras?: { hasUpvoted?: boolean | undefined },
): PublicIssueDetail {
  const resource = {
    reportedBy: doc.reportedBy.toString(),
    authorityId: doc.authorityId ? doc.authorityId.toString() : null,
    assignedTo: doc.assignedTo ? doc.assignedTo.toString() : null,
    state: doc.address?.state ?? null,
  };

  let allowedTransitions: AllowedTransitionSummary[] = [];
  let canConfirm = false;
  let canReopen = false;

  if (viewer) {
    allowedTransitions = getAllowedTransitionsForRole(doc.status, viewer.role)
      .filter((rule) =>
        can(viewer, 'issue:transition', {
          ...resource,
          fromStatus: doc.status,
          toStatus: rule.to,
        }),
      )
      .map((rule) => ({
        to: rule.to,
        requiresRemarks: rule.requiresRemarks,
        requiresResolutionPhoto: rule.requiresResolutionPhoto,
        requiresMasterIssueId: rule.requiresMasterIssueId,
      }));

    canConfirm =
      doc.status === 'RESOLVED' &&
      can(viewer, 'issue:transition', {
        ...resource,
        fromStatus: 'RESOLVED',
        toStatus: 'CLOSED',
      });

    const refTime = doc.closedAt ?? doc.resolvedAt;
    const withinReopenWindow = Boolean(
      refTime && Date.now() - refTime.getTime() <= REOPEN_WINDOW_DAYS * 86_400_000,
    );
    canReopen =
      (doc.status === 'RESOLVED' || doc.status === 'CLOSED') &&
      doc.reopenCount < MAX_REOPEN_COUNT &&
      withinReopenWindow &&
      can(viewer, 'issue:transition', {
        ...resource,
        fromStatus: doc.status,
        toStatus: 'REOPENED',
      });
  }

  return {
    ...toPublicSummary(doc, authMap),
    locationSource: doc.locationSource,
    locationAccuracyM: doc.locationAccuracyM ?? null,
    history: historyDocs.map(toHistoryEntry),
    resolutionImages: doc.resolutionImages.map((img) => ({
      url: img.url,
      thumbUrl: img.thumbUrl,
    })),
    assignedTo: doc.assignedTo ? doc.assignedTo.toString() : null,
    assignedToName: doc.assignedToName ?? null,
    rejectionReasonCode: doc.rejectionReasonCode ?? null,
    duplicateOfId: doc.duplicateOf ? doc.duplicateOf.toString() : null,
    possibleDuplicates: (doc.possibleDuplicates ?? []).map((dup) => ({
      issueId: dup.issueId,
      publicId: dup.publicId,
      title: dup.title,
      status: dup.status,
      category: dup.category,
      affectedCount: dup.affectedCount,
      distanceM: dup.distanceM,
      geoScore: dup.geoScore,
      textScore: dup.textScore,
      timeScore: dup.timeScore,
      score: dup.score,
      isStrongMatch: dup.isStrongMatch,
    })),
    hasUpvoted: extras?.hasUpvoted ?? false,
    resolvedAt: doc.resolvedAt ? doc.resolvedAt.toISOString() : null,
    closedAt: doc.closedAt ? doc.closedAt.toISOString() : null,
    reopenCount: doc.reopenCount,
    canConfirm,
    canReopen,
    allowedTransitions,
  };
}

function bboxToCcwGeoPolygon(bbox: [number, number, number, number]) {
  const [minLng, minLat, maxLng, maxLat] = bbox;
  return {
    type: 'Polygon' as const,
    coordinates: [
      [
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ],
    ],
  };
}

function clusterCellSizeForZoom(zoom: number): number {
  if (zoom <= 5) return 2.0;
  if (zoom <= 7) return 0.5;
  if (zoom <= 9) return 0.15;
  if (zoom <= 11) return 0.04;
  return 0.01;
}

export async function listPublicIssues(query: ListIssuesQuery) {
  const filter: Record<string, unknown> = { visibility: 'PUBLIC' };
  if (query.state) filter['address.state'] = query.state;
  if (query.district) filter['address.district'] = query.district;
  if (query.city) filter['address.city'] = query.city;
  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;
  if (query.severity) filter.severity = query.severity;
  if (query.bbox) {
    filter.location = {
      $geoWithin: {
        $geometry: bboxToCcwGeoPolygon(parseBboxString(query.bbox)),
      },
    };
  }
  if (query.q && query.q.trim().length > 0) {
    const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { title: { $regex: escaped, $options: 'i' } },
      { description: { $regex: escaped, $options: 'i' } },
      { publicId: { $regex: escaped, $options: 'i' } },
    ];
  }

  const sortMap: Record<ListIssuesQuery['sort'], Record<string, 1 | -1>> = {
    newest: { createdAt: -1 },
    priority: { priorityScore: -1, createdAt: -1 },
    upvotes: { affectedCount: -1, createdAt: -1 },
  };

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    IssueModel.find(filter).sort(sortMap[query.sort]).skip(skip).limit(query.limit).exec(),
    IssueModel.countDocuments(filter).exec(),
  ]);

  return {
    items: await summariesWithCommunity(docs),
    page: query.page,
    limit: query.limit,
    total,
  };
}

async function summariesWithCommunity(docs: IssueDocument[]) {
  const [authMap, checks] = await Promise.all([buildAuthorityMap(docs), communityResults(docs)]);
  return docs.map((doc) => ({
    ...toPublicSummary(doc, authMap),
    communityVerified: checks.get(doc._id.toString())?.verified ?? false,
  }));
}

export async function getIssueByIdOrPublicId(
  idOrPublicId: string,
  viewer?: PolicyActor | null,
): Promise<PublicIssueDetail> {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrPublicId);
  const query = isObjectId ? { _id: idOrPublicId } : { publicId: idOrPublicId.toUpperCase() };
  const doc = await IssueModel.findOne(query).exec();
  if (!doc) {
    throw notFound('Issue not found');
  }

  if (doc.visibility !== 'PUBLIC') {
    const isOwner = Boolean(viewer && doc.reportedBy.toString() === viewer.id);
    const isPrivileged = Boolean(viewer && can(viewer, 'moderation:queue_read'));
    if (!isOwner && !isPrivileged) {
      throw notFound('Issue not found');
    }
  }

  const [checks, authMap, historyDocs, existingUpvote] = await Promise.all([
    communityResults([doc], viewer),
    buildAuthorityMap([doc]),
    IssueHistoryModel.find({ issueId: doc._id }).sort({ createdAt: 1 }).exec(),
    viewer && mongoose.Types.ObjectId.isValid(viewer.id)
      ? UpvoteModel.exists({
          issueId: doc._id,
          userId: new mongoose.Types.ObjectId(viewer.id),
        }).exec()
      : Promise.resolve(null),
  ]);

  const detail = buildIssueDetailFromParts(doc, authMap, historyDocs, viewer, {
    hasUpvoted: Boolean(existingUpvote),
  });
  const communityResolution = checks.get(doc._id.toString());
  return communityResolution
    ? { ...detail, communityResolution, communityVerified: communityResolution.verified }
    : detail;
}

export async function listUserIssues(userId: string, page: number, limit: number) {
  const skip = (page - 1) * limit;
  const filter = { reportedBy: new mongoose.Types.ObjectId(userId) };
  const [docs, total] = await Promise.all([
    IssueModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
    IssueModel.countDocuments(filter).exec(),
  ]);
  return {
    items: await summariesWithCommunity(docs),
    page,
    limit,
    total,
  };
}

interface RawClusterGroup {
  _id: { gx: number; gy: number };
  count: number;
  avgLng: number;
  avgLat: number;
  dominantCategory: IssueCategory;
}

export async function getMapIssues(query: MapIssuesQuery): Promise<MapIssuesResponse> {
  const bbox = query.bbox
    ? parseBboxString(query.bbox)
    : ([68, 6, 98, 38] as [number, number, number, number]);
  const filter: Record<string, unknown> = {
    visibility: 'PUBLIC',
    location: {
      $geoWithin: {
        $geometry: bboxToCcwGeoPolygon(bbox),
      },
    },
  };
  if (query.state) filter['address.state'] = query.state;
  if (query.district) filter['address.district'] = query.district;
  if (query.city) filter['address.city'] = query.city;
  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;
  if (query.severity) filter.severity = query.severity;

  const shouldCluster = query.zoom < 12 || (query.mode === 'heat' && query.zoom < 13);

  if (shouldCluster) {
    const cell = clusterCellSizeForZoom(query.zoom);
    const pipeline: mongoose.PipelineStage[] = [
      { $match: filter },
      {
        $facet: {
          meta: [{ $count: 'total' }],
          clusters: [
            {
              $group: {
                _id: {
                  gx: {
                    $floor: {
                      $divide: [{ $arrayElemAt: ['$location.coordinates', 0] }, cell],
                    },
                  },
                  gy: {
                    $floor: {
                      $divide: [{ $arrayElemAt: ['$location.coordinates', 1] }, cell],
                    },
                  },
                },
                count: { $sum: 1 },
                avgLng: { $avg: { $arrayElemAt: ['$location.coordinates', 0] } },
                avgLat: { $avg: { $arrayElemAt: ['$location.coordinates', 1] } },
                dominantCategory: { $first: '$category' },
              },
            },
            { $sort: { count: -1 } },
            { $limit: query.limit + 1 },
          ],
        },
      },
    ];

    const [result] = await IssueModel.aggregate<{
      meta: { total: number }[];
      clusters: RawClusterGroup[];
    }>(pipeline).exec();

    const totalInBbox = result?.meta[0]?.total ?? 0;
    const rawClusters = result?.clusters ?? [];
    const capped = rawClusters.length > query.limit;
    const items: MapClusterFeature[] = rawClusters.slice(0, query.limit).map((cluster) => ({
      type: 'cluster',
      id: `c:${cell}:${cluster._id.gx}:${cluster._id.gy}`,
      coordinates: [
        Math.round(cluster.avgLng * 1_000_000) / 1_000_000,
        Math.round(cluster.avgLat * 1_000_000) / 1_000_000,
      ],
      count: cluster.count,
      dominantCategory: cluster.dominantCategory,
    }));

    return {
      ok: true,
      mode: query.mode === 'heat' ? 'heat' : 'clusters',
      zoom: query.zoom,
      totalInBbox,
      capped,
      cellSizeDeg: cell,
      items,
    };
  }

  const [docs, totalInBbox] = await Promise.all([
    IssueModel.find(filter)
      .sort({ priorityScore: -1, createdAt: -1 })
      .limit(query.limit)
      .select('publicId title category severity status location address.city routingStatus')
      .exec(),
    IssueModel.countDocuments(filter).exec(),
  ]);

  const items: MapPointFeature[] = docs.map((doc) => ({
    type: 'point',
    id: doc._id.toString(),
    publicId: doc.publicId,
    title: doc.title,
    category: doc.category,
    severity: doc.severity,
    status: doc.status,
    coordinates: [doc.location?.coordinates[0] ?? 0, doc.location?.coordinates[1] ?? 0],
    city: doc.address?.city ?? null,
    routingStatus: doc.routingStatus,
  }));

  return {
    ok: true,
    mode: query.mode === 'heat' ? 'heat' : 'points',
    zoom: query.zoom,
    totalInBbox,
    capped: totalInBbox > query.limit,
    cellSizeDeg: null,
    items,
  };
}

export async function getNearbyIssues(query: NearbyIssuesQuery): Promise<NearbyIssuesResponse> {
  const matchFilter: Record<string, unknown> = { visibility: 'PUBLIC' };
  if (query.category) matchFilter.category = query.category;
  if (query.status) matchFilter.status = query.status;
  if (query.severity) matchFilter.severity = query.severity;

  const skip = (query.page - 1) * query.limit;
  const pipeline: mongoose.PipelineStage[] = [
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [query.lng, query.lat] },
        distanceField: 'distanceM',
        maxDistance: query.radius,
        spherical: true,
        query: matchFilter,
      },
    },
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: query.limit }],
        meta: [{ $count: 'total' }],
      },
    },
  ];

  const [facet] = await IssueModel.aggregate<{
    items: (IssueDocument & { distanceM: number })[];
    meta: { total: number }[];
  }>(pipeline).exec();

  const docs = facet?.items ?? [];
  const total = facet?.meta[0]?.total ?? 0;
  const authMap = await buildAuthorityMap(docs);

  const items: NearbyIssueItem[] = docs.map((doc) => ({
    ...toPublicSummary(doc, authMap),
    distanceM: Math.round(doc.distanceM),
  }));

  return {
    ok: true,
    center: [query.lng, query.lat],
    radiusM: query.radius,
    page: query.page,
    limit: query.limit,
    total,
    items,
  };
}
