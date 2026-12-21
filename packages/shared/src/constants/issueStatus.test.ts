import { describe, expect, it } from 'vitest';
import {
  canRoleTransitionIssue,
  findTransitionRule,
  getAllowedTransitionsForRole,
  ISSUE_STATUSES,
  STATUS_TRANSITION_RULES,
} from './issueStatus.js';
import { ROLES } from './roles.js';

const EXPECTED_ALLOWED_PAIRS = new Set<string>([
  'SUBMITTED->UNDER_REVIEW',
  'UNDER_REVIEW->ASSIGNED',
  'UNDER_REVIEW->REJECTED',
  'UNDER_REVIEW->DUPLICATE',
  'ASSIGNED->IN_PROGRESS',
  'IN_PROGRESS->RESOLVED',
  'RESOLVED->CLOSED',
  'RESOLVED->REOPENED',
  'CLOSED->REOPENED',
  'REOPENED->ASSIGNED',
]);

describe('Issue Lifecycle State Machine (Exhaustive 9x9 x 6-Role Matrix)', () => {
  it('permits exactly the 10 documented transitions and rejects all other 71 pairs', () => {
    for (const from of ISSUE_STATUSES) {
      for (const to of ISSUE_STATUSES) {
        const key = `${from}->${to}`;
        const rule = findTransitionRule(from, to);
        if (EXPECTED_ALLOWED_PAIRS.has(key)) {
          expect(rule, `Expected rule for ${key}`).toBeDefined();
        } else {
          expect(rule, `Unexpected rule for disallowed transition ${key}`).toBeUndefined();
          for (const role of ROLES) {
            expect(
              canRoleTransitionIssue(from, to, role),
              `Role ${role} should not transition ${key}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it('enforces exact allowed roles and mandatory metadata flags on every transition rule', () => {
    expect(STATUS_TRANSITION_RULES).toHaveLength(10);

    for (const rule of STATUS_TRANSITION_RULES) {
      for (const role of ROLES) {
        const allowed = canRoleTransitionIssue(rule.from, rule.to, role);
        expect(allowed).toBe(rule.allowedRoles.includes(role));
      }
    }

    // Critical guard checks
    expect(findTransitionRule('IN_PROGRESS', 'RESOLVED')?.requiresResolutionPhoto).toBe(true);
    expect(findTransitionRule('IN_PROGRESS', 'RESOLVED')?.requiresRemarks).toBe(true);
    expect(findTransitionRule('UNDER_REVIEW', 'REJECTED')?.requiresRemarks).toBe(true);
    expect(findTransitionRule('UNDER_REVIEW', 'DUPLICATE')?.requiresMasterIssueId).toBe(true);
    expect(canRoleTransitionIssue('IN_PROGRESS', 'RESOLVED', 'CITIZEN')).toBe(false);
    expect(canRoleTransitionIssue('RESOLVED', 'REOPENED', 'CITIZEN')).toBe(true);
    expect(canRoleTransitionIssue('CLOSED', 'REOPENED', 'DEPARTMENT_STAFF')).toBe(false);
  });

  it('returns only permitted outgoing transitions for a role and status', () => {
    const citizenFromResolved = getAllowedTransitionsForRole('RESOLVED', 'CITIZEN').map(
      (r) => r.to,
    );
    expect(citizenFromResolved.sort()).toEqual(['CLOSED', 'REOPENED']);

    const staffFromAssigned = getAllowedTransitionsForRole('ASSIGNED', 'DEPARTMENT_STAFF').map(
      (r) => r.to,
    );
    expect(staffFromAssigned).toEqual(['IN_PROGRESS']);

    const terminalRejected = getAllowedTransitionsForRole('REJECTED', 'SUPER_ADMIN');
    expect(terminalRejected).toEqual([]);
  });
});
