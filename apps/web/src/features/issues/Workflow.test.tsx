// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicComment, PublicIssueDetail } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';

const CITIZEN_USER = {
  id: 'u-cit',
  name: 'Asha Citizen',
  email: 'asha@example.in',
  role: 'CITIZEN',
  authorityId: null,
  state: null,
  locale: 'en',
  isEmailVerified: true,
  isActive: true,
  createdAt: new Date().toISOString(),
};

const MANAGER_USER = {
  id: 'u-mgr',
  name: 'Meera Manager',
  email: 'meera@blr.example.in',
  role: 'DEPARTMENT_MANAGER',
  authorityId: 'auth-blr',
  state: 'Karnataka',
  locale: 'en',
  isEmailVerified: true,
  isActive: true,
  createdAt: new Date().toISOString(),
};

const BASE_ISSUE: PublicIssueDetail = {
  id: 'iss-77',
  publicId: 'CC-2026-000077',
  title: 'Damaged footpath curb at Indiranagar',
  description: 'Broken curbstone creating hazard for pedestrians and wheelchairs.',
  category: 'ROADS_POTHOLES',
  severity: 'HIGH',
  status: 'RESOLVED',
  location: { type: 'Point', coordinates: [77.64, 12.97] },
  address: {
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    locality: 'Indiranagar',
    pincode: '560038',
  },
  images: [],
  resolutionImages: [
    {
      url: '/api/v1/uploads/objects/issues/2026/u-mgr/after.webp',
      thumbUrl: '/api/v1/uploads/objects/issues/2026/u-mgr/after.thumb.webp',
    },
  ],
  routingStatus: 'AUTHORITY_ACTIVE',
  authority: {
    id: 'auth-blr',
    name: 'Bengaluru Civic Demo Authority',
    type: 'MUNICIPAL_CORPORATION',
    stateName: 'Karnataka',
    onboardingStatus: 'ACTIVE',
    categories: ['ROADS_POTHOLES'],
    defaultSlaHours: 48,
  },
  departmentName: 'Roads & Streetlights Division',
  assignedTo: 'u-staff',
  assignedToName: 'Raju',
  rejectionReasonCode: null,
  duplicateOfId: null,
  reporter: { displayName: 'Asha', isAnonymous: false },
  affectedCount: 2,
  priorityScore: 68,
  slaDueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
  resolvedAt: new Date().toISOString(),
  closedAt: null,
  reopenCount: 0,
  canConfirm: true,
  canReopen: true,
  allowedTransitions: [],
  locationSource: 'MANUAL_PIN',
  locationAccuracyM: null,
  history: [
    {
      id: 'h1',
      from: 'IN_PROGRESS',
      to: 'RESOLVED',
      actorRole: 'DEPARTMENT_STAFF',
      remarks: 'Repaired curbstone with fresh concrete',
      createdAt: new Date().toISOString(),
    },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function renderAt(route: string) {
  return render(
    <AppProviders queryClient={createAppQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('Web Phase 6 Workflow Controls, Comments Isolation & Staff Queue', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.cookie = 'cc_csrf=csrf-tok; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows independent votes and updates the community badge without closing a report', async () => {
    let voted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/me')) return Response.json({ ok: true, user: CITIZEN_USER });
        if (url.endsWith('/community-resolution')) {
          expect(init?.method).toBe('PUT');
          voted = init?.body === JSON.stringify({ vote: 'FIXED' });
          return Response.json({ ok: true });
        }
        if (url.endsWith('/issues/CC-2026-000077'))
          return Response.json({
            ok: true,
            issue: {
              ...BASE_ISSUE,
              status: 'SUBMITTED',
              canConfirm: false,
              authority: null,
              routingStatus: 'NO_AUTHORITY_ONBOARDED',
              communityResolution: {
                fixed: voted ? 3 : 2,
                open: 0,
                verified: voted,
                myVote: voted ? 'FIXED' : null,
                canVote: true,
              },
            },
          });
        return Response.json({ ok: true, items: [], unreadCount: 0 });
      }),
    );
    renderAt('/issues/CC-2026-000077');
    fireEvent.click(await screen.findByText('I saw it fixed'));
    expect(await screen.findByText('Community verified as fixed')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Withdraw my vote'));
    expect(await screen.findByText('Community resolution check')).toBeInTheDocument();
  });

  it('lets reporter view proof photos, confirm/reopen resolution, and hides internal note option', async () => {
    const publicComment: PublicComment = {
      id: 'c1',
      issueId: 'iss-77',
      authorDisplayName: 'Raju',
      authorRole: 'DEPARTMENT_STAFF',
      body: 'Repairs finished this morning.',
      kind: 'PUBLIC',
      attachments: [],
      createdAt: new Date().toISOString(),
    };

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, user: CITIZEN_USER }), { status: 200 }),
        );
      }
      if (url.endsWith('/comments')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, items: [publicComment] }), { status: 200 }),
        );
      }
      if (url.endsWith('/confirm')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              issue: { ...BASE_ISSUE, status: 'CLOSED', canConfirm: false },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/reopen')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              issue: { ...BASE_ISSUE, status: 'REOPENED', reopenCount: 1, canReopen: false },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/issues/CC-2026-000077')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, issue: BASE_ISSUE }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/issues/CC-2026-000077');

    await waitFor(
      () => {
        expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /dispute \/ reopen/i })).toBeInTheDocument();
        expect(screen.getByText(/resolution proof photos \(after\)/i)).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(screen.queryByText(/internal note \(staff\/admins only\)/i)).not.toBeInTheDocument();

    // Reopen flow
    fireEvent.click(screen.getByRole('button', { name: /dispute \/ reopen/i }));
    fireEvent.change(screen.getByLabelText(/reason for reopening/i), {
      target: { value: 'Edge concrete already cracked again' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit reopen request/i }));
    expect(await screen.findByText(/issue reopened for further action/i)).toBeInTheDocument();

    // Confirm flow
    fireEvent.click(screen.getByRole('button', { name: /confirm resolution/i }));
    expect(await screen.findByText(/resolution confirmed and issue closed/i)).toBeInTheDocument();
  }, 15_000);

  it('lets managers post INTERNAL notes, resolve with proof photo, and bulk assign from /staff', async () => {
    const managerIssue: PublicIssueDetail = {
      ...BASE_ISSUE,
      status: 'IN_PROGRESS',
      resolutionImages: [],
      canConfirm: false,
      canReopen: false,
      allowedTransitions: [
        {
          to: 'RESOLVED',
          requiresRemarks: true,
          requiresResolutionPhoto: true,
          requiresMasterIssueId: false,
        },
      ],
    };

    const internalComment: PublicComment = {
      id: 'c-int',
      issueId: 'iss-77',
      authorDisplayName: 'Meera',
      authorRole: 'DEPARTMENT_MANAGER',
      body: 'Dispatching truck #12 internally',
      kind: 'INTERNAL',
      attachments: [],
      createdAt: new Date().toISOString(),
    };

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, user: MANAGER_USER }), { status: 200 }),
        );
      }
      if (url.includes('/staff/assignees')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              items: [
                {
                  id: 'u-staff',
                  name: 'Raju Staff',
                  role: 'DEPARTMENT_STAFF',
                  authorityId: 'auth-blr',
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/staff/queue')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              scope: 'staff',
              page: 1,
              limit: 15,
              total: 1,
              items: [managerIssue],
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/staff/bulk-assign')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, updatedIds: ['CC-2026-000077'], errors: [] }), {
            status: 200,
          }),
        );
      }
      if (url.endsWith('/comments')) {
        if (init?.method === 'POST') {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, comment: internalComment }), { status: 201 }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, items: [internalComment] }), { status: 200 }),
        );
      }
      if (url.endsWith('/uploads/sign')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              objectKey: 'issues/2026/u-mgr/proof.png',
              uploadUrl: '/api/v1/uploads/direct?sig=ok',
              method: 'PUT',
              headers: { 'Content-Type': 'image/png' },
              expiresInSeconds: 300,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/uploads/direct')) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }
      if (url.endsWith('/uploads/verify')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              image: {
                objectKey: 'issues/2026/u-mgr/proof.webp',
                url: '/api/v1/uploads/objects/proof.webp',
                thumbUrl: '/api/v1/uploads/objects/proof.thumb.webp',
                exifPresent: false,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/status')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, issue: { ...managerIssue, status: 'RESOLVED' } }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/issues/CC-2026-000077')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, issue: managerIssue }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/issues/CC-2026-000077');
    expect(await screen.findByText('Internal only', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/dispatching truck #12 internally/i)).toBeInTheDocument();

    // Post internal note
    fireEvent.click(screen.getByLabelText(/internal note \(staff\/admins only\)/i));
    fireEvent.change(screen.getByLabelText(/add a comment/i), {
      target: { value: 'Ordered fresh cement bags' },
    });
    fireEvent.click(screen.getByRole('button', { name: /post comment/i }));

    // Move to RESOLVED with proof photo upload
    fireEvent.click(screen.getByRole('button', { name: /move to resolved/i }));
    const fileInput = screen.getByLabelText<HTMLInputElement>(/upload resolution proof photo/i);
    fireEvent.change(fileInput, {
      target: { files: [new File(['png'], 'after.png', { type: 'image/png' })] },
    });
    expect(await screen.findByText(/1 proof photo\(s\) uploaded/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/remarks \/ work notes/i), {
      target: { value: 'Repaired curb completely' },
    });
    fireEvent.click(screen.getByRole('button', { name: /apply status update/i }));
    expect(await screen.findByText(/status updated: resolved/i)).toBeInTheDocument();

    // Navigate to Staff Queue and bulk assign
    fireEvent.click(screen.getByRole('link', { name: /staff queue/i }));
    expect(
      await screen.findByRole('heading', { name: /authority staff workspace/i }, { timeout: 5000 }),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText(/select CC-2026-000077/i));
    fireEvent.click(screen.getByRole('button', { name: /bulk assign/i }));
    await waitFor(() => {
      expect(screen.getByText(/assigned 1 issue\(s\)/i)).toBeInTheDocument();
    });
  }, 15_000);
});
