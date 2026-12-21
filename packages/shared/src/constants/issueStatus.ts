import { z } from 'zod';
import type { Role } from './roles.js';

export const ISSUE_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
  'REJECTED',
  'DUPLICATE',
  'REOPENED',
] as const;

export const issueStatusSchema = z.enum(ISSUE_STATUSES);
export type IssueStatus = z.infer<typeof issueStatusSchema>;

export interface StatusTransitionRule {
  readonly from: IssueStatus;
  readonly to: IssueStatus;
  readonly allowedRoles: readonly Role[];
  readonly requiresRemarks: boolean;
  readonly requiresResolutionPhoto: boolean;
  readonly requiresMasterIssueId: boolean;
}

export const STATUS_TRANSITION_RULES: readonly StatusTransitionRule[] = [
  {
    from: 'SUBMITTED',
    to: 'UNDER_REVIEW',
    allowedRoles: ['MODERATOR', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'UNDER_REVIEW',
    to: 'ASSIGNED',
    allowedRoles: ['DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'UNDER_REVIEW',
    to: 'REJECTED',
    allowedRoles: ['MODERATOR', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: true,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'UNDER_REVIEW',
    to: 'DUPLICATE',
    allowedRoles: ['MODERATOR', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: true,
  },
  {
    from: 'ASSIGNED',
    to: 'IN_PROGRESS',
    allowedRoles: ['DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'IN_PROGRESS',
    to: 'RESOLVED',
    allowedRoles: ['DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: true,
    requiresResolutionPhoto: true,
    requiresMasterIssueId: false,
  },
  {
    from: 'RESOLVED',
    to: 'CLOSED',
    allowedRoles: ['CITIZEN', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'RESOLVED',
    to: 'REOPENED',
    allowedRoles: ['CITIZEN'],
    requiresRemarks: true,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'CLOSED',
    to: 'REOPENED',
    allowedRoles: ['CITIZEN'],
    requiresRemarks: true,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
  {
    from: 'REOPENED',
    to: 'ASSIGNED',
    allowedRoles: ['DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN'],
    requiresRemarks: false,
    requiresResolutionPhoto: false,
    requiresMasterIssueId: false,
  },
];

export const REJECTION_REASON_CODES = [
  'OUT_OF_SCOPE',
  'INSUFFICIENT_EVIDENCE',
  'PRIVATE_PROPERTY',
  'EMERGENCY_112',
  'SPAM_OR_ABUSE',
  'OTHER',
] as const;

export const rejectionReasonCodeSchema = z.enum(REJECTION_REASON_CODES);
export type RejectionReasonCode = z.infer<typeof rejectionReasonCodeSchema>;

export const REOPEN_WINDOW_DAYS = 14;
export const MAX_REOPEN_COUNT = 1;

export function findTransitionRule(
  from: IssueStatus,
  to: IssueStatus,
): StatusTransitionRule | undefined {
  return STATUS_TRANSITION_RULES.find((rule) => rule.from === from && rule.to === to);
}

export function canRoleTransitionIssue(from: IssueStatus, to: IssueStatus, role: Role): boolean {
  const rule = findTransitionRule(from, to);
  if (!rule) {
    return false;
  }
  return rule.allowedRoles.includes(role);
}

export function getAllowedTransitionsForRole(
  from: IssueStatus,
  role: Role,
): readonly StatusTransitionRule[] {
  return STATUS_TRANSITION_RULES.filter(
    (rule) => rule.from === from && rule.allowedRoles.includes(role),
  );
}
