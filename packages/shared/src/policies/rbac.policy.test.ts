import { describe, expect, it } from 'vitest';
import { can, type PolicyActor } from '../policies/rbac.policy.js';

const citizen: PolicyActor = {
  id: 'u-cit-1',
  role: 'CITIZEN',
  isActive: true,
  isEmailVerified: true,
};

const staff: PolicyActor = {
  id: 'u-staff-1',
  role: 'DEPARTMENT_STAFF',
  isActive: true,
  isEmailVerified: true,
  authorityId: 'auth-1',
};

const manager: PolicyActor = {
  id: 'u-mgr-1',
  role: 'DEPARTMENT_MANAGER',
  isActive: true,
  isEmailVerified: true,
  authorityId: 'auth-1',
};

const stateAdmin: PolicyActor = {
  id: 'u-state-1',
  role: 'STATE_ADMIN',
  isActive: true,
  isEmailVerified: true,
  state: 'Karnataka',
};

const moderator: PolicyActor = {
  id: 'u-mod-1',
  role: 'MODERATOR',
  isActive: true,
  isEmailVerified: true,
};

const superAdmin: PolicyActor = {
  id: 'u-super-1',
  role: 'SUPER_ADMIN',
  isActive: true,
  isEmailVerified: true,
};

describe('central RBAC can() policy', () => {
  it('denies unauthenticated or suspended actors by default', () => {
    expect(can(null, 'me:read')).toBe(false);
    expect(can({ ...citizen, isActive: false }, 'me:read')).toBe(false);
  });

  it('enforces email verification for issue creation and upvotes', () => {
    expect(can({ ...citizen, isEmailVerified: false }, 'issue:create')).toBe(false);
    expect(can(citizen, 'issue:create')).toBe(true);
    expect(can(citizen, 'issue:upvote')).toBe(true);
  });

  it('enforces ownership on session revocation and citizen reopen', () => {
    expect(can(citizen, 'session:revoke', { ownerId: 'u-cit-1' })).toBe(true);
    expect(can(citizen, 'session:revoke', { ownerId: 'u-other' })).toBe(false);
    expect(can(citizen, 'issue:reopen', { reportedBy: 'u-cit-1' })).toBe(true);
    expect(can(citizen, 'issue:reopen', { reportedBy: 'u-other' })).toBe(false);
  });

  it('denies internal notes to citizens and scopes authority/state actors', () => {
    expect(can(citizen, 'issue:read_internal_notes', { authorityId: 'auth-1' })).toBe(false);
    expect(can(staff, 'issue:read_internal_notes', { authorityId: 'auth-1' })).toBe(true);
    expect(can(staff, 'issue:read_internal_notes', { authorityId: 'auth-2' })).toBe(false);
    expect(can(stateAdmin, 'issue:read_internal_notes', { state: 'Karnataka' })).toBe(true);
    expect(can(stateAdmin, 'issue:read_internal_notes', { state: 'Maharashtra' })).toBe(false);
  });

  it('scopes issue transitions by role, authority, and state', () => {
    expect(
      can(citizen, 'issue:transition', {
        fromStatus: 'IN_PROGRESS',
        toStatus: 'RESOLVED',
        reportedBy: 'u-cit-1',
      }),
    ).toBe(false);

    expect(
      can(staff, 'issue:transition', {
        fromStatus: 'IN_PROGRESS',
        toStatus: 'RESOLVED',
        authorityId: 'auth-1',
        assignedTo: 'u-staff-1',
      }),
    ).toBe(true);

    expect(
      can(staff, 'issue:transition', {
        fromStatus: 'IN_PROGRESS',
        toStatus: 'RESOLVED',
        authorityId: 'auth-2',
        assignedTo: 'u-staff-1',
      }),
    ).toBe(false);

    expect(
      can(manager, 'issue:transition', {
        fromStatus: 'UNDER_REVIEW',
        toStatus: 'ASSIGNED',
        authorityId: 'auth-1',
      }),
    ).toBe(true);
  });

  it('restricts admin, state, moderation, and staff queues strictly', () => {
    expect(can(citizen, 'staff:queue_read')).toBe(false);
    expect(can(staff, 'authority:analytics_read')).toBe(false);
    expect(can(manager, 'state:overview_read')).toBe(false);
    expect(can(stateAdmin, 'moderation:queue_read')).toBe(false);
    expect(can(moderator, 'admin:users_manage')).toBe(false);
    expect(can(superAdmin, 'admin:users_manage')).toBe(true);
    expect(can(superAdmin, 'admin:audit_logs_read')).toBe(true);
    expect(can(superAdmin, 'moderation:decide')).toBe(true);
  });

  it('evaluates confirm, authority:manage, and invalid transitions across roles', () => {
    expect(can(citizen, 'issue:confirm', { reportedBy: 'u-cit-1' })).toBe(true);
    expect(can(citizen, 'issue:confirm', { reportedBy: 'u-other' })).toBe(false);
    expect(can(stateAdmin, 'issue:confirm', { state: 'Karnataka' })).toBe(true);
    expect(can(superAdmin, 'issue:confirm', { state: 'Delhi' })).toBe(true);

    expect(can(citizen, 'authority:manage', { state: 'Karnataka' })).toBe(false);
    expect(can(stateAdmin, 'authority:manage')).toBe(true);
    expect(can(stateAdmin, 'authority:manage', { state: 'Karnataka' })).toBe(true);
    expect(can(stateAdmin, 'authority:manage', { state: 'Bihar' })).toBe(false);
    expect(can(superAdmin, 'authority:manage', { state: 'Bihar' })).toBe(true);

    expect(can(citizen, 'issue:transition', {})).toBe(false);
    expect(
      can(citizen, 'issue:transition', {
        fromStatus: 'RESOLVED',
        toStatus: 'CLOSED',
        reportedBy: 'u-cit-1',
      }),
    ).toBe(true);
    expect(
      can(stateAdmin, 'issue:transition', {
        fromStatus: 'UNDER_REVIEW',
        toStatus: 'ASSIGNED',
        state: 'Karnataka',
      }),
    ).toBe(true);
    expect(
      can(moderator, 'issue:transition', {
        fromStatus: 'SUBMITTED',
        toStatus: 'UNDER_REVIEW',
      }),
    ).toBe(true);
  });
});
