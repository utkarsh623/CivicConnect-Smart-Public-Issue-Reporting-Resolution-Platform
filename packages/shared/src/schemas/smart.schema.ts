import { z } from 'zod';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  issueCategorySchema,
  issueSeveritySchema,
  type IssueCategory,
  type IssueSeverity,
} from '../constants/categories.js';
import type { IssueStatus } from '../constants/issueStatus.js';
import { lngLatTupleSchema } from './geo.schema.js';

export const scoringWeightsSchema = z
  .object({
    severity: z.number().min(0).max(1),
    impact: z.number().min(0).max(1),
    affected: z.number().min(0).max(1),
    time: z.number().min(0).max(1),
  })
  .refine(
    (w) => Math.abs(w.severity + w.impact + w.affected + w.time - 1) < 0.001,
    'Priority weights must sum to 1.0',
  );

export const duplicateWeightsSchema = z
  .object({
    geo: z.number().min(0).max(1),
    text: z.number().min(0).max(1),
    time: z.number().min(0).max(1),
  })
  .refine(
    (w) => Math.abs(w.geo + w.text + w.time - 1) < 0.001,
    'Duplicate weights must sum to 1.0',
  );

export const scoringConfigSchema = z.object({
  weights: scoringWeightsSchema,
  severityScores: z.record(issueSeveritySchema, z.number().min(0).max(100)),
  categoryImpactScores: z.record(issueCategorySchema, z.number().min(0).max(100)),
  defaultSlaHoursBySeverity: z.record(issueSeveritySchema, z.number().min(1).max(720)),
  duplicate: z.object({
    defaultRadiusM: z.number().min(5).max(500),
    categoryRadiusM: z.record(z.string(), z.number().min(5).max(500)).default({}),
    lookbackDays: z.number().int().min(1).max(180),
    suggestThreshold: z.number().min(0.1).max(1),
    flagThreshold: z.number().min(0.1).max(1),
    weights: duplicateWeightsSchema,
  }),
});
export type ScoringConfig = z.infer<typeof scoringConfigSchema>;

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  weights: {
    severity: 0.4,
    impact: 0.3,
    affected: 0.2,
    time: 0.1,
  },
  severityScores: {
    LOW: 25,
    MEDIUM: 50,
    HIGH: 75,
    CRITICAL: 100,
  },
  categoryImpactScores: {
    PUBLIC_SAFETY_HAZARD: 95,
    WATER_SUPPLY: 85,
    DRAINAGE_SEWAGE: 85,
    STREETLIGHTS: 70,
    ROADS_POTHOLES: 65,
    WASTE_SANITATION: 60,
    TRAFFIC_SIGNAGE: 55,
    PARKS_PUBLIC_SPACES: 35,
    OTHER: 30,
  },
  defaultSlaHoursBySeverity: {
    LOW: 168,
    MEDIUM: 72,
    HIGH: 24,
    CRITICAL: 12,
  },
  duplicate: {
    defaultRadiusM: 30,
    categoryRadiusM: {
      WATER_SUPPLY: 75,
      DRAINAGE_SEWAGE: 75,
      STREETLIGHTS: 40,
      ROADS_POTHOLES: 30,
    },
    lookbackDays: 30,
    suggestThreshold: 0.5,
    flagThreshold: 0.35,
    weights: {
      geo: 0.5,
      text: 0.3,
      time: 0.2,
    },
  },
};

export interface PriorityBreakdown {
  severity: number;
  impact: number;
  affected: number;
  time: number;
  score: number;
}

export interface DuplicateCandidate {
  issueId: string;
  publicId: string;
  title: string;
  status: IssueStatus;
  category: IssueCategory;
  affectedCount: number;
  distanceM: number;
  geoScore: number;
  textScore: number;
  timeScore: number;
  score: number;
  isStrongMatch: boolean;
}

export const checkDuplicatesInputSchema = z.object({
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(3000).default(''),
  category: issueCategorySchema,
  coordinates: lngLatTupleSchema,
});
export type CheckDuplicatesInput = z.infer<typeof checkDuplicatesInputSchema>;

export interface UpvoteResponse {
  ok: true;
  affectedCount: number;
  hasUpvoted: boolean;
  priorityScore: number;
  priorityBreakdown: PriorityBreakdown;
}

export const hotspotsQuerySchema = z.object({
  state: z.string().trim().max(80).optional(),
  category: issueCategorySchema.optional(),
  days: z.coerce.number().int().min(1).max(365).default(30),
  cellDeg: z.coerce.number().min(0.005).max(0.5).default(0.01),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});
export type HotspotsQuery = z.infer<typeof hotspotsQuerySchema>;

export interface HotspotItem {
  id: string;
  center: [number, number];
  state: string | null;
  district: string | null;
  city: string | null;
  count: number;
  avgPriority: number;
  dominantCategory: IssueCategory;
}

export interface HotspotsResponse {
  ok: true;
  days: number;
  cellDeg: number;
  items: HotspotItem[];
  cached: boolean;
}

export const analyticsQuerySchema = z.object({
  state: z.string().trim().max(80).optional(),
  authorityId: z.string().trim().max(64).optional(),
  days: z.coerce.number().int().min(1).max(365).default(90),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export interface AnalyticsKpis {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
  closed: number;
  rejected: number;
  duplicate: number;
  slaAtRisk: number;
  slaOverdue: number;
  slaBreachRatePct: number;
  resolutionRatePct: number;
  avgTimeToResolveHours: number | null;
}

export interface AnalyticsOverviewResponse {
  ok: true;
  scope: {
    level: 'NATIONAL' | 'STATE' | 'AUTHORITY';
    state: string | null;
    authorityId: string | null;
    days: number;
  };
  kpis: AnalyticsKpis;
  monthlyTrend: { month: string; reported: number; resolved: number }[];
  byCategory: { category: IssueCategory; count: number; resolved: number }[];
  bySeverity: { severity: IssueSeverity; count: number }[];
  byState: { state: string; count: number; resolved: number; overdue: number }[];
  byAuthority: {
    authorityId: string;
    name: string;
    count: number;
    resolved: number;
    overdue: number;
    resolutionRatePct: number;
  }[];
  hotspots: HotspotItem[];
}

export interface PublicSummaryResponse {
  ok: true;
  totalPublicIssues: number;
  resolvedOrClosed: number;
  activeAuthorities: number;
  statesCovered: number;
  cached: boolean;
}

export { ISSUE_CATEGORIES, ISSUE_SEVERITIES };
