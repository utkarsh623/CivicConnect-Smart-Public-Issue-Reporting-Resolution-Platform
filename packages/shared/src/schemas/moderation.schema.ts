import { z } from 'zod';

export const ABUSE_TARGET_TYPES = ['ISSUE', 'COMMENT'] as const;
export const abuseTargetTypeSchema = z.enum(ABUSE_TARGET_TYPES);
export type AbuseTargetType = z.infer<typeof abuseTargetTypeSchema>;

export const ABUSE_REASON_CODES = [
  'PERSONAL_ATTACK',
  'DOXXING_PII',
  'SPAM_OR_SCAM',
  'PRIVATE_PROPERTY',
  'FALSE_OR_MISLEADING',
  'OTHER',
] as const;
export const abuseReasonCodeSchema = z.enum(ABUSE_REASON_CODES);
export type AbuseReasonCode = z.infer<typeof abuseReasonCodeSchema>;

export const ABUSE_REPORT_STATUSES = [
  'PENDING',
  'DISMISSED',
  'CONTENT_HIDDEN',
  'CONTENT_RESTORED',
  'USER_SUSPENDED',
] as const;
export const abuseReportStatusSchema = z.enum(ABUSE_REPORT_STATUSES);
export type AbuseReportStatus = z.infer<typeof abuseReportStatusSchema>;

export const MODERATION_DECISIONS = [
  'DISMISS',
  'HIDE_CONTENT',
  'RESTORE_CONTENT',
  'SUSPEND_USER',
] as const;
export const moderationDecisionActionSchema = z.enum(MODERATION_DECISIONS);
export type ModerationDecisionAction = z.infer<typeof moderationDecisionActionSchema>;

export const createAbuseReportSchema = z.object({
  targetType: abuseTargetTypeSchema,
  targetId: z.string().trim().min(1).max(64),
  reason: abuseReasonCodeSchema,
  details: z.string().trim().max(500).optional(),
});
export type CreateAbuseReportInput = z.infer<typeof createAbuseReportSchema>;

export const moderationDecisionSchema = z.object({
  action: moderationDecisionActionSchema,
  note: z.string().trim().max(500).optional(),
});
export type ModerationDecisionInput = z.infer<typeof moderationDecisionSchema>;

export const listModerationQuerySchema = z.object({
  status: abuseReportStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ListModerationQuery = z.infer<typeof listModerationQuerySchema>;

export interface PublicAbuseReport {
  id: string;
  targetType: AbuseTargetType;
  targetId: string;
  issuePublicId: string | null;
  targetSummary: string;
  reason: AbuseReasonCode;
  details: string | null;
  status: AbuseReportStatus;
  decidedByRole: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ModerationQueueResponse {
  ok: true;
  items: PublicAbuseReport[];
  page: number;
  limit: number;
  total: number;
}
