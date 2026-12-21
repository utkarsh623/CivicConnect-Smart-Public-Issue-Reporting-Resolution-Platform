import type { IssueStatus } from '../constants/issueStatus.js';
import { canRoleTransitionIssue } from '../constants/issueStatus.js';
import type { Role } from '../constants/roles.js';

export interface PolicyActor {
  id: string;
  role: Role;
  isActive: boolean;
  isEmailVerified?: boolean;
  authorityId?: string | null;
  state?: string | null;
}

export interface PolicyResource {
  ownerId?: string | null;
  reportedBy?: string | null;
  authorityId?: string | null;
  assignedTo?: string | null;
  state?: string | null;
  fromStatus?: IssueStatus;
  toStatus?: IssueStatus;
}

export type PolicyAction =
  | 'me:read'
  | 'me:update'
  | 'me:export'
  | 'me:delete'
  | 'auth:manage_sessions'
  | 'session:revoke'
  | 'issue:create'
  | 'issue:upvote'
  | 'issue:comment_public'
  | 'issue:read_internal_notes'
  | 'issue:transition'
  | 'issue:confirm'
  | 'issue:reopen'
  | 'staff:queue_read'
  | 'authority:analytics_read'
  | 'authority:manage'
  | 'state:overview_read'
  | 'moderation:queue_read'
  | 'moderation:decide'
  | 'admin:users_manage'
  | 'admin:audit_logs_read';

export function can(
  actor: PolicyActor | null | undefined,
  action: PolicyAction,
  resource?: PolicyResource,
): boolean {
  if (!actor || !actor.isActive) {
    return false;
  }

  const { role } = actor;

  switch (action) {
    case 'me:read':
    case 'me:update':
    case 'me:export':
    case 'me:delete':
    case 'auth:manage_sessions':
      return true;

    case 'session:revoke':
      return Boolean(resource?.ownerId && resource.ownerId === actor.id);

    case 'issue:create':
    case 'issue:upvote':
    case 'issue:comment_public':
      return actor.isEmailVerified === true;

    case 'issue:confirm':
      if (role === 'SUPER_ADMIN') return true;
      if (role === 'STATE_ADMIN') {
        return Boolean(actor.state && resource?.state && actor.state === resource.state);
      }
      return Boolean(resource?.reportedBy && resource.reportedBy === actor.id);

    case 'issue:reopen':
      return Boolean(resource?.reportedBy && resource.reportedBy === actor.id);

    case 'issue:read_internal_notes':
      if (role === 'SUPER_ADMIN' || role === 'MODERATOR') return true;
      if (role === 'STATE_ADMIN') {
        return Boolean(actor.state && resource?.state && actor.state === resource.state);
      }
      if (role === 'DEPARTMENT_MANAGER' || role === 'DEPARTMENT_STAFF') {
        return Boolean(
          actor.authorityId && resource?.authorityId && actor.authorityId === resource.authorityId,
        );
      }
      return false;

    case 'issue:transition': {
      if (!resource?.fromStatus || !resource.toStatus) return false;
      if (!canRoleTransitionIssue(resource.fromStatus, resource.toStatus, role)) {
        return false;
      }
      if (role === 'SUPER_ADMIN' || role === 'MODERATOR') return true;
      if (role === 'CITIZEN') {
        return Boolean(resource.reportedBy && resource.reportedBy === actor.id);
      }
      if (role === 'STATE_ADMIN') {
        return Boolean(actor.state && resource.state && actor.state === resource.state);
      }
      if (role === 'DEPARTMENT_MANAGER') {
        return Boolean(
          actor.authorityId && resource.authorityId && actor.authorityId === resource.authorityId,
        );
      }
      if (role === 'DEPARTMENT_STAFF') {
        return Boolean(
          actor.authorityId &&
          resource.authorityId &&
          actor.authorityId === resource.authorityId &&
          (!resource.assignedTo || resource.assignedTo === actor.id),
        );
      }
      return false;
    }

    case 'staff:queue_read':
      return (
        role === 'DEPARTMENT_STAFF' ||
        role === 'DEPARTMENT_MANAGER' ||
        role === 'STATE_ADMIN' ||
        role === 'SUPER_ADMIN'
      );

    case 'authority:analytics_read':
      return role === 'DEPARTMENT_MANAGER' || role === 'STATE_ADMIN' || role === 'SUPER_ADMIN';

    case 'authority:manage':
      if (role === 'SUPER_ADMIN') return true;
      if (role === 'STATE_ADMIN') {
        if (!resource?.state) return true;
        return Boolean(actor.state && actor.state === resource.state);
      }
      return false;

    case 'state:overview_read':
      return role === 'STATE_ADMIN' || role === 'SUPER_ADMIN';

    case 'moderation:queue_read':
    case 'moderation:decide':
      return role === 'MODERATOR' || role === 'SUPER_ADMIN';

    case 'admin:users_manage':
    case 'admin:audit_logs_read':
      return role === 'SUPER_ADMIN';
  }
}
