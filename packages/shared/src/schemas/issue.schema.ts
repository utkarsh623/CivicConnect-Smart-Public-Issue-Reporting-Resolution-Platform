import { z } from 'zod';
import {
  isWithinIndiaBounds,
  issueCategorySchema,
  issueSeveritySchema,
} from '../constants/categories.js';
import { issueStatusSchema, rejectionReasonCodeSchema } from '../constants/issueStatus.js';
import type { roleSchema } from '../constants/roles.js';
import {
  lngLatTupleSchema,
  type authorityPublicSummarySchema,
  type routingStatusSchema,
} from './geo.schema.js';
import type { DuplicateCandidate, PriorityBreakdown } from './smart.schema.js';

export const LOCATION_SOURCES = ['GPS', 'MANUAL_PIN'] as const;
export const locationSourceSchema = z.enum(LOCATION_SOURCES);
export type LocationSource = z.infer<typeof locationSourceSchema>;

export const ISSUE_VISIBILITIES = ['PUBLIC', 'HIDDEN_PENDING_REVIEW'] as const;
export const issueVisibilitySchema = z.enum(ISSUE_VISIBILITIES);
export type IssueVisibility = z.infer<typeof issueVisibilitySchema>;

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const allowedImageMimeSchema = z.enum(ALLOWED_IMAGE_MIME_TYPES);
export type AllowedImageMime = z.infer<typeof allowedImageMimeSchema>;

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES_PER_ISSUE = 3;

export const signUploadSchema = z.object({
  contentType: allowedImageMimeSchema,
  sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
});
export type SignUploadInput = z.infer<typeof signUploadSchema>;

export const verifyUploadSchema = z.object({
  objectKey: z
    .string()
    .trim()
    .min(10)
    .max(240)
    .regex(
      /^(?:pending\/)?issues\/[a-zA-Z0-9/_-]+\.(jpg|jpeg|png|webp)$/,
      'Invalid upload object key',
    ),
});
export type VerifyUploadInput = z.infer<typeof verifyUploadSchema>;

export const issueImageRefSchema = z.object({
  objectKey: z.string().trim().min(10).max(240),
  url: z.string().min(1).max(500),
  thumbUrl: z.string().min(1).max(500),
  exifPresent: z.boolean().default(false),
  takenAt: z.string().datetime().optional(),
});
export type IssueImageRef = z.infer<typeof issueImageRefSchema>;

export const createIssueSchema = z.object({
  title: z.string().trim().min(5, 'Title must be at least 5 characters').max(140),
  description: z
    .string()
    .trim()
    .min(15, 'Please describe the issue in at least 15 characters')
    .max(3000),
  category: issueCategorySchema,
  severity: issueSeveritySchema.default('MEDIUM'),
  coordinates: lngLatTupleSchema,
  locationAccuracyM: z.number().min(0).max(50_000).optional(),
  locationSource: locationSourceSchema,
  address: z
    .object({
      locality: z.string().trim().max(120).optional(),
      pincode: z
        .string()
        .trim()
        .regex(/^[1-9][0-9]{5}$/, 'Enter a valid 6-digit Indian PIN code')
        .optional()
        .or(z.literal('')),
    })
    .default({}),
  images: z.array(issueImageRefSchema).max(MAX_IMAGES_PER_ISSUE).default([]),
  anonymousDisplay: z.boolean().default(false),
});
export type CreateIssueInput = z.infer<typeof createIssueSchema>;

export const bboxStringSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      const parts = val.split(',').map((p) => Number(p.trim()));
      if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
      const [minLng, minLat, maxLng, maxLat] = parts as [number, number, number, number];
      return (
        minLng >= -180 &&
        maxLng <= 180 &&
        minLat >= -90 &&
        maxLat <= 90 &&
        minLng < maxLng &&
        minLat < maxLat
      );
    },
    {
      message: 'bbox must be "minLng,minLat,maxLng,maxLat" with min < max and valid coordinates',
    },
  );

export function parseBboxString(val: string): [number, number, number, number] {
  const parts = val.split(',').map((p) => Number(p.trim()));
  return [parts[0] ?? 68, parts[1] ?? 6, parts[2] ?? 98, parts[3] ?? 38];
}

export const listIssuesQuerySchema = z.object({
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  category: issueCategorySchema.optional(),
  status: issueStatusSchema.optional(),
  severity: issueSeveritySchema.optional(),
  bbox: bboxStringSchema.optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['newest', 'priority', 'upvotes']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListIssuesQuery = z.infer<typeof listIssuesQuerySchema>;

export const mapIssuesQuerySchema = z.object({
  bbox: bboxStringSchema.optional(),
  zoom: z.coerce.number().min(0).max(22).default(5),
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  category: issueCategorySchema.optional(),
  status: issueStatusSchema.optional(),
  severity: issueSeveritySchema.optional(),
  mode: z.enum(['auto', 'heat']).default('auto'),
  limit: z.coerce.number().int().min(1).max(500).default(250),
});
export type MapIssuesQuery = z.infer<typeof mapIssuesQuerySchema>;

export const nearbyIssuesQuerySchema = z
  .object({
    lng: z.coerce.number().min(-180).max(180),
    lat: z.coerce.number().min(-90).max(90),
    radius: z.coerce.number().min(50).max(50_000).default(2000),
    category: issueCategorySchema.optional(),
    status: issueStatusSchema.optional(),
    severity: issueSeveritySchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine((data) => isWithinIndiaBounds(data.lng, data.lat), {
    message:
      'Coordinates must be [longitude, latitude] inside India bounds (lng 68..98, lat 6..38)',
    path: ['lng'],
  });
export type NearbyIssuesQuery = z.infer<typeof nearbyIssuesQuerySchema>;

export const communityVoteSchema = z
  .object({ vote: z.enum(['FIXED', 'OPEN', 'WITHDRAW']) })
  .strict();
export type CommunityVote = z.infer<typeof communityVoteSchema>['vote'];
export const COMMUNITY_RULE = { days: 30, minimum: 3, percent: 75 } as const;
export interface CommunityResolution {
  fixed: number;
  open: number;
  verified: boolean;
  myVote: Exclude<CommunityVote, 'WITHDRAW'> | null;
  canVote: boolean;
}

export interface PublicIssueSummary {
  communityVerified?: boolean;
  id: string;
  publicId: string;
  title: string;
  description: string;
  category: z.infer<typeof issueCategorySchema>;
  severity: z.infer<typeof issueSeveritySchema>;
  status: z.infer<typeof issueStatusSchema>;
  location: {
    type: 'Point';
    coordinates: [number, number];
  };
  address: {
    state: string | null;
    district: string | null;
    city: string | null;
    locality: string | null;
    pincode: string | null;
  };
  images: {
    url: string;
    thumbUrl: string;
  }[];
  routingStatus: z.infer<typeof routingStatusSchema>;
  authority: z.infer<typeof authorityPublicSummarySchema> | null;
  departmentName: string | null;
  reporter: {
    displayName: string;
    isAnonymous: boolean;
  };
  affectedCount: number;
  priorityScore: number;
  priorityBreakdown?: PriorityBreakdown | undefined;
  clusterSize?: number | undefined;
  slaDueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueHistoryEntry {
  id: string;
  from: z.infer<typeof issueStatusSchema> | null;
  to: z.infer<typeof issueStatusSchema>;
  actorRole: z.infer<typeof roleSchema>;
  remarks: string | null;
  createdAt: string;
}

export interface AllowedTransitionSummary {
  to: z.infer<typeof issueStatusSchema>;
  requiresRemarks: boolean;
  requiresResolutionPhoto: boolean;
  requiresMasterIssueId: boolean;
}

export interface PublicIssueDetail extends PublicIssueSummary {
  communityResolution?: CommunityResolution;
  locationSource: LocationSource;
  locationAccuracyM: number | null;
  history: IssueHistoryEntry[];
  resolutionImages: {
    url: string;
    thumbUrl: string;
  }[];
  assignedTo: string | null;
  assignedToName: string | null;
  rejectionReasonCode: z.infer<typeof rejectionReasonCodeSchema> | null;
  duplicateOfId: string | null;
  possibleDuplicates?: DuplicateCandidate[] | undefined;
  hasUpvoted?: boolean | undefined;
  resolvedAt: string | null;
  closedAt: string | null;
  reopenCount: number;
  canConfirm: boolean;
  canReopen: boolean;
  allowedTransitions: AllowedTransitionSummary[];
}

export const COMMENT_KINDS = ['PUBLIC', 'INTERNAL'] as const;
export const commentKindSchema = z.enum(COMMENT_KINDS);
export type CommentKind = z.infer<typeof commentKindSchema>;

export const transitionIssueStatusSchema = z.object({
  to: issueStatusSchema,
  remarks: z.string().trim().max(500).optional(),
  rejectionReasonCode: rejectionReasonCodeSchema.optional(),
  masterIssueId: z.string().trim().min(3).max(64).optional(),
  resolutionImages: z.array(issueImageRefSchema).max(MAX_IMAGES_PER_ISSUE).default([]),
  authorityId: z.string().trim().min(1).max(64).optional(),
  departmentId: z.string().trim().min(1).max(64).optional(),
  assignedTo: z.string().trim().min(1).max(64).optional(),
});
export type TransitionIssueStatusInput = z.infer<typeof transitionIssueStatusSchema>;

export const assignIssueSchema = z.object({
  authorityId: z.string().trim().min(1).max(64),
  departmentId: z.string().trim().min(1).max(64).nullable().optional(),
  assignedTo: z.string().trim().min(1).max(64).nullable().optional(),
  remarks: z.string().trim().max(500).optional(),
});
export type AssignIssueInput = z.infer<typeof assignIssueSchema>;

export const bulkAssignIssuesSchema = z.object({
  issueIds: z.array(z.string().trim().min(1).max(64)).min(1).max(25),
  authorityId: z.string().trim().min(1).max(64),
  departmentId: z.string().trim().min(1).max(64).nullable().optional(),
  assignedTo: z.string().trim().min(1).max(64).nullable().optional(),
  remarks: z.string().trim().max(500).optional(),
});
export type BulkAssignIssuesInput = z.infer<typeof bulkAssignIssuesSchema>;

export const confirmIssueSchema = z.object({
  remarks: z.string().trim().max(500).optional(),
});
export type ConfirmIssueInput = z.infer<typeof confirmIssueSchema>;

export const reopenIssueSchema = z.object({
  remarks: z
    .string()
    .trim()
    .min(5, 'Please provide a clear reason (at least 5 characters) to reopen')
    .max(500),
  attachments: z.array(issueImageRefSchema).max(MAX_IMAGES_PER_ISSUE).default([]),
});
export type ReopenIssueInput = z.infer<typeof reopenIssueSchema>;

export const createCommentSchema = z.object({
  body: z.string().trim().min(2, 'Comment cannot be empty').max(1500),
  kind: commentKindSchema.default('PUBLIC'),
  attachments: z.array(issueImageRefSchema).max(MAX_IMAGES_PER_ISSUE).default([]),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const staffQueueQuerySchema = z.object({
  status: issueStatusSchema.optional(),
  category: issueCategorySchema.optional(),
  severity: issueSeveritySchema.optional(),
  assignedTo: z.string().trim().max(64).optional(),
  sort: z.enum(['priority', 'sla', 'newest']).default('priority'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type StaffQueueQuery = z.infer<typeof staffQueueQuerySchema>;

export interface PublicComment {
  id: string;
  issueId: string;
  authorDisplayName: string;
  authorRole: z.infer<typeof roleSchema>;
  body: string;
  kind: CommentKind;
  attachments: { url: string; thumbUrl: string }[];
  createdAt: string;
}

export interface StaffAssigneeSummary {
  id: string;
  name: string;
  role: z.infer<typeof roleSchema>;
  authorityId: string | null;
}

export interface MapClusterFeature {
  type: 'cluster';
  id: string;
  coordinates: [number, number];
  count: number;
  dominantCategory: z.infer<typeof issueCategorySchema>;
}

export interface MapPointFeature {
  type: 'point';
  id: string;
  publicId: string;
  title: string;
  category: z.infer<typeof issueCategorySchema>;
  severity: z.infer<typeof issueSeveritySchema>;
  status: z.infer<typeof issueStatusSchema>;
  coordinates: [number, number];
  city: string | null;
  routingStatus: z.infer<typeof routingStatusSchema>;
}

export interface MapIssuesResponse {
  ok: true;
  mode: 'clusters' | 'points' | 'heat';
  zoom: number;
  totalInBbox: number;
  capped: boolean;
  cellSizeDeg: number | null;
  items: (MapClusterFeature | MapPointFeature)[];
}

export interface NearbyIssueItem extends PublicIssueSummary {
  distanceM: number;
}

export interface NearbyIssuesResponse {
  ok: true;
  center: [number, number];
  radiusM: number;
  page: number;
  limit: number;
  total: number;
  items: NearbyIssueItem[];
}
