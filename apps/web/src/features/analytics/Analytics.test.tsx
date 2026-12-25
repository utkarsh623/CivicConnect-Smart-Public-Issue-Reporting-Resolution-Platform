// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SCORING_CONFIG,
  type AnalyticsOverviewResponse,
  type PublicIssueDetail,
} from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';
import { AuthorityManagement } from './components/AuthorityManagement';
import { AreaPicker } from './components/AreaPicker';
import { RoutingCheck } from './components/RoutingCheck';
import { reviewArea } from './components/BoundaryPreview';

vi.mock('socket.io-client', () => ({
  io: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

vi.mock('./components/AnalyticsCharts', () => ({
  AnalyticsCharts: () => <div data-testid="analytics-charts-mock">Charts Rendered</div>,
}));

const SUPER_ADMIN = {
  id: 'sa1',
  name: 'Admin',
  email: 'admin@example.in',
  role: 'SUPER_ADMIN',
  authorityId: null,
  state: null,
  locale: 'en',
  isEmailVerified: true,
  isActive: true,
  createdAt: new Date().toISOString(),
};

const OVERVIEW: AnalyticsOverviewResponse = {
  ok: true,
  scope: { level: 'NATIONAL', state: null, authorityId: null, days: 90 },
  kpis: {
    total: 42,
    open: 12,
    inProgress: 5,
    resolved: 20,
    closed: 10,
    rejected: 0,
    duplicate: 0,
    slaAtRisk: 3,
    slaOverdue: 2,
    slaBreachRatePct: 4.8,
    resolutionRatePct: 71.4,
    avgTimeToResolveHours: 14.2,
  },
  monthlyTrend: [{ month: '2026-12', reported: 42, resolved: 30 }],
  byCategory: [{ category: 'ROADS_POTHOLES', count: 20, resolved: 12 }],
  bySeverity: [{ severity: 'HIGH', count: 15 }],
  byState: [{ state: 'Karnataka', count: 42, resolved: 30, overdue: 2 }],
  byAuthority: [
    {
      authorityId: 'auth1',
      name: 'Bengaluru Civic Demo Authority',
      count: 42,
      resolved: 30,
      overdue: 2,
      resolutionRatePct: 71.4,
    },
  ],
  hotspots: [
    {
      id: 'h:0.01:7759:1297',
      center: [77.59, 12.97],
      state: 'Karnataka',
      district: 'Bengaluru Urban',
      city: 'Bengaluru',
      count: 9,
      avgPriority: 81,
      dominantCategory: 'ROADS_POTHOLES',
    },
  ],
};

const ISSUE_DETAIL: PublicIssueDetail = {
  id: 'iss1',
  publicId: 'CC-2026-000099',
  title: 'Overflowing storm drain',
  description: 'Drain overflowing near school bus stop.',
  category: 'DRAINAGE_SEWAGE',
  severity: 'HIGH',
  status: 'SUBMITTED',
  location: { type: 'Point', coordinates: [77.5946, 12.9716] },
  address: {
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    locality: 'MG Road',
    pincode: '560001',
  },
  images: [],
  resolutionImages: [],
  routingStatus: 'AUTHORITY_ACTIVE',
  authority: null,
  departmentName: null,
  reporter: { displayName: 'Asha', isAnonymous: false },
  affectedCount: 2,
  priorityScore: 71,
  priorityBreakdown: { severity: 75, impact: 85, affected: 40, time: 10, score: 71 },
  clusterSize: 2,
  slaDueAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  locationSource: 'MANUAL_PIN',
  locationAccuracyM: null,
  history: [],
  assignedTo: null,
  assignedToName: null,
  rejectionReasonCode: null,
  duplicateOfId: null,
  possibleDuplicates: [],
  hasUpvoted: false,
  resolvedAt: null,
  closedAt: null,
  reopenCount: 0,
  canConfirm: false,
  canReopen: false,
  allowedTransitions: [],
};

describe('Web Phase 8 Analytics Dashboard & Upvote/Breakdown UI', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.cookie = 'cc_csrf=tok; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('previews a single feature locally and only submits the reviewed geometry after confirmation', async () => {
    const writes: unknown[] = [];
    const change = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if (init?.method === 'POST' && typeof init.body === 'string') {
          writes.push(JSON.parse(init.body));
          return Response.json({ item: { id: 'test-area' } });
        }
        return Response.json({ items: [] });
      }),
    );
    render(
      <QueryClientProvider client={createAppQueryClient({ retry: false })}>
        <AreaPicker path={[]} state={null} change={change} adding />
      </QueryClientProvider>,
    );
    for (const name of ['Name', 'Area code', 'Boundary source', 'Source licence', 'Version']) {
      fireEvent.change(screen.getByLabelText(name), { target: { value: 'Test' } });
    }
    const boundary = {
      type: 'Polygon',
      coordinates: [
        [
          [77, 12],
          [78, 12],
          [78, 13],
          [77, 12],
        ],
      ],
    };
    const raw = screen.getByLabelText(/Paste verified/);
    fireEvent.change(raw, {
      target: {
        value: JSON.stringify({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { ignore: true }, geometry: boundary }],
        }),
      },
    });
    fireEvent.click(screen.getByText('Preview boundary'));
    expect(screen.getByRole('img', { name: 'Service area outline' })).toBeInTheDocument();
    expect(writes).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New name' } });
    expect(screen.queryByText('Save this service area')).toBeNull();
    fireEvent.click(screen.getByText('Preview boundary'));
    fireEvent.click(screen.getByText('Save this service area'));
    await waitFor(() => expect(change).toHaveBeenCalled());
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ type: 'STATE', name: 'New name', parentId: null, boundary });
  });

  it('rejects ambiguous collections, swapped coordinates and oversized service areas', () => {
    const data = new FormData();
    for (const key of ['name', 'code', 'source', 'sourceLicence', 'version']) data.set(key, 'Test');
    const review = (geometry: unknown) => {
      data.set('boundary', JSON.stringify(geometry));
      return reviewArea(data, 'STATE', null);
    };
    expect(review({ type: 'FeatureCollection', features: [{}, {}] })).toBe('badBoundary');
    expect(
      review({
        type: 'Polygon',
        coordinates: [
          [
            [12, 77],
            [13, 77],
            [13, 78],
            [12, 77],
          ],
        ],
      }),
    ).toBe('outside');
    const rings = [
      [
        [77, 12],
        [78, 12],
        [78, 13],
        [77, 12],
      ],
    ];
    expect(
      review({ type: 'MultiPolygon', coordinates: Array.from({ length: 3500 }, () => rings) }),
    ).toBe('tooLarge');
  });

  it('checks routing through a read request and clears the result after edits', async () => {
    const fetchMock = vi.fn(() =>
      Response.json({
        jurisdiction: { city: { name: 'Test city' } },
        routing: {
          status: 'AUTHORITY_ACTIVE',
          authority: { name: 'Test team', onboardingStatus: 'ACTIVE' },
          department: { name: 'Road crew' },
          candidateAuthorities: [{}],
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <QueryClientProvider client={createAppQueryClient({ retry: false })}>
        <RoutingCheck />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Longitude/), { target: { value: '77' } });
    fireEvent.change(screen.getByLabelText(/Latitude/), { target: { value: '12' } });
    fireEvent.click(screen.getByText('Check routing'));
    expect(await screen.findByText('Road crew')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/geo/resolve?lng=77&lat=12&category=ROADS_POTHOLES'),
      expect.objectContaining({ method: 'GET' }),
    );
    fireEvent.change(screen.getByLabelText(/Latitude/), { target: { value: '13' } });
    await waitFor(() => expect(screen.queryByText('Road crew')).toBeNull());
  });

  it('creates an invited authority in the selected area and exposes department and staff controls', async () => {
    let created: unknown;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if (input.includes('/geo/units'))
          return Response.json({ items: [{ id: 's1', name: 'Bihar', code: '10', type: 'STATE' }] });
        if (init?.method === 'POST' && typeof init.body === 'string') {
          created = JSON.parse(init.body);
          return Response.json({ ok: true });
        }
        return Response.json({
          items:
            created && typeof created === 'object'
              ? [{ ...created, id: 'a1', areas: ['Bihar'], isActive: true }]
              : [],
          total: created ? 1 : 0,
        });
      }),
    );
    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <AuthorityManagement user={{ ...SUPER_ADMIN, role: 'SUPER_ADMIN', locale: 'en' }} />
      </AppProviders>,
    );
    fireEvent.click(screen.getByText('Manage authorities'));
    fireEvent.click(screen.getByText('Add authority'));
    await screen.findByText('Bihar (10)');
    fireEvent.change(screen.getByLabelText(/^State/), { target: { value: 's1' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Local roads' } });
    fireEvent.click(screen.getByLabelText('Roads & Potholes'));
    fireEvent.click(screen.getByText('Save changes'));
    expect(await screen.findByText('Local roads')).toBeInTheDocument();
    expect(created).toMatchObject({
      onboardingStatus: 'INVITED',
      categories: ['ROADS_POTHOLES'],
      geoUnitIds: ['s1'],
      stateName: 'Bihar',
    });
    expect(screen.getByText('Staff access')).toBeInTheDocument();
    expect(screen.getByText('Departments')).toBeInTheDocument();
  });

  it('renders /admin KPIs, hotspots, authority table, CSV export, and SUPER_ADMIN scoring config', async () => {
    let savedConfigCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: SUPER_ADMIN }), { status: 200 }),
          );
        }
        if (url.includes('/admin/analytics/export.csv')) {
          return Promise.resolve(
            new Response('publicId,title\nCC-2026-001,Test\n', {
              status: 200,
              headers: { 'Content-Type': 'text/csv; charset=utf-8' },
            }),
          );
        }
        if (url.includes('/admin/analytics/overview')) {
          return Promise.resolve(new Response(JSON.stringify(OVERVIEW), { status: 200 }));
        }
        if (url.includes('/admin/config/scoring') && init?.method === 'PATCH') {
          savedConfigCalls += 1;
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, config: DEFAULT_SCORING_CONFIG }), {
              status: 200,
            }),
          );
        }
        if (url.includes('/admin/config/scoring')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, config: DEFAULT_SCORING_CONFIG }), {
              status: 200,
            }),
          );
        }
        if (url.includes('/notifications')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ ok: true, items: [], unreadCount: 0, page: 1, limit: 1, total: 0 }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/admin']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText('Analytics & Governance Dashboard', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect((await screen.findAllByText('42')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('71.4%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Bengaluru Civic Demo Authority')).toBeInTheDocument();
    expect(await screen.findByTestId('analytics-charts-mock')).toBeInTheDocument();

    // CSV export button calls sanitized endpoint cleanly
    URL.createObjectURL = vi.fn(() => 'blob:mock-csv');
    URL.revokeObjectURL = vi.fn();
    fireEvent.click(screen.getByRole('button', { name: /export csv/i }));
    expect(await screen.findByText(/sanitized csv exported/i)).toBeInTheDocument();

    // Invalid weights sum rejected client-side
    const sevInput = await screen.findByLabelText(/severity weight/i);
    fireEvent.change(sevInput, { target: { value: '0.9' } });
    fireEvent.click(screen.getByRole('button', { name: /save configuration/i }));
    expect(await screen.findByText(/weights must sum to 1\.0/i)).toBeInTheDocument();

    // Restore valid weight and submit
    fireEvent.change(sevInput, { target: { value: '0.4' } });
    fireEvent.click(screen.getByRole('button', { name: /save configuration/i }));
    await waitFor(() => {
      expect(savedConfigCalls).toBe(1);
    });
  }, 15_000);

  it('toggles upvote and displays priority breakdown on issue detail page', async () => {
    let upvoted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: SUPER_ADMIN }), { status: 200 }),
          );
        }
        if (url.endsWith('/reports') && init?.method === 'POST') {
          return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 201 }));
        }
        if (url.endsWith('/upvote') && init?.method === 'POST') {
          upvoted = true;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                affectedCount: 3,
                hasUpvoted: true,
                priorityScore: 73,
                priorityBreakdown: { severity: 75, impact: 85, affected: 50, time: 10, score: 73 },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/issues/CC-2026-000099/comments')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 }),
          );
        }
        if (url.includes('/issues/CC-2026-000099')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                issue: {
                  ...ISSUE_DETAIL,
                  affectedCount: upvoted ? 3 : 2,
                  hasUpvoted: upvoted,
                  priorityScore: upvoted ? 73 : 71,
                },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/notifications')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ ok: true, items: [], unreadCount: 0, page: 1, limit: 1, total: 0 }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/issues/CC-2026-000099']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText(/priority score breakdown/i)).toBeInTheDocument();
    const upvoteBtn = screen.getByRole('button', { name: /i'm affected too/i });
    fireEvent.click(upvoteBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /affected \(3\)/i })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    // Exercise inline abuse flag form
    fireEvent.click(screen.getByRole('button', { name: /report abuse/i }));
    fireEvent.change(await screen.findByLabelText(/reason for reporting/i), {
      target: { value: 'DOXXING_PII' },
    });
    fireEvent.change(screen.getByPlaceholderText(/do not paste personal phone/i), {
      target: { value: 'Contains phone number' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit flag/i }));
    expect(await screen.findByText(/flagged for moderator review/i)).toBeInTheDocument();
  }, 15_000);
});
