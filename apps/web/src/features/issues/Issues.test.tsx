// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicIssueDetail, PublicIssueSummary } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';
import { compressIssueImage } from './lib/imageCompress';
import {
  clearDraft,
  enqueueOfflineReport,
  loadDraft,
  loadQueuedReports,
  removeQueuedReport,
} from './lib/offlineDraftQueue';

const VERIFIED_USER = {
  id: 'u-asha',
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

const SAMPLE_ISSUE: PublicIssueSummary = {
  id: 'iss-1',
  publicId: 'CC-2026-000042',
  title: 'Broken streetlight near bus terminal',
  description: 'Three pole lights have been completely dark for over a week near platform 2.',
  category: 'STREETLIGHTS',
  severity: 'HIGH',
  status: 'SUBMITTED',
  location: { type: 'Point', coordinates: [77.5946, 12.9716] },
  address: {
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    city: 'Bengaluru',
    locality: 'Majestic',
    pincode: '560009',
  },
  images: [
    {
      url: '/api/v1/uploads/objects/issues/2026/u-asha/clean.webp',
      thumbUrl: '/api/v1/uploads/objects/issues/2026/u-asha/clean.thumb.webp',
    },
  ],
  routingStatus: 'AUTHORITY_ACTIVE',
  authority: {
    id: 'auth-blr',
    name: 'Bengaluru Civic Demo Authority',
    type: 'MUNICIPAL_CORPORATION',
    stateName: 'Karnataka',
    onboardingStatus: 'ACTIVE',
    categories: ['STREETLIGHTS'],
    defaultSlaHours: 48,
  },
  departmentName: 'Roads & Streetlights Division',
  reporter: { displayName: 'Anonymous', isAnonymous: true },
  affectedCount: 1,
  priorityScore: 48,
  slaDueAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const SAMPLE_DETAIL: PublicIssueDetail = {
  ...SAMPLE_ISSUE,
  locationSource: 'GPS',
  locationAccuracyM: 14,
  history: [
    {
      id: 'hist-1',
      from: null,
      to: 'SUBMITTED',
      actorRole: 'CITIZEN',
      remarks: 'Submitted and routed to Bengaluru Civic Demo Authority',
      createdAt: new Date().toISOString(),
    },
  ],
  resolutionImages: [],
  assignedTo: null,
  assignedToName: null,
  rejectionReasonCode: null,
  duplicateOfId: null,
  resolvedAt: null,
  closedAt: null,
  reopenCount: 0,
  canConfirm: false,
  canReopen: false,
  allowedTransitions: [],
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

describe('Web Phase 4 Issue Reporting, Offline Drafts, Public List & Detail', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.cookie = 'cc_csrf=csrf-token; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('completes 3-step report flow with GPS, signed upload, and publicId tracking receipt', async () => {
    vi.stubGlobal('navigator', {
      onLine: true,
      language: 'en-IN',
      geolocation: {
        getCurrentPosition: (ok: PositionCallback) => {
          ok({
            coords: {
              longitude: 77.5946,
              latitude: 12.9716,
              accuracy: 14,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          });
        },
      },
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, user: VERIFIED_USER }), { status: 200 }),
        );
      }
      if (url.endsWith('/uploads/sign')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              objectKey: 'issues/2026/u-asha/raw.png',
              uploadUrl: '/api/v1/uploads/direct?key=k&sig=s',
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
                objectKey: 'issues/2026/u-asha/clean.webp',
                url: '/api/v1/uploads/objects/issues/2026/u-asha/clean.webp',
                thumbUrl: '/api/v1/uploads/objects/issues/2026/u-asha/clean.thumb.webp',
                exifPresent: false,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/geo/resolve')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              coordinates: [77.5946, 12.9716],
              inIndiaBounds: true,
              jurisdiction: {
                state: { id: 's', type: 'STATE', code: '29', name: 'Karnataka', parentId: null },
                district: null,
                city: { id: 'c', type: 'CITY', code: 'BLR', name: 'Bengaluru', parentId: null },
                ward: null,
              },
              routing: {
                status: 'AUTHORITY_ACTIVE',
                message: 'Active onboarded authority',
                authority: SAMPLE_ISSUE.authority,
                department: { id: 'd1', name: 'Roads & Streetlights Division' },
                candidateAuthorities: [],
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/issues')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, issue: SAMPLE_DETAIL }), { status: 201 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/report');

    const categorySelect = await screen.findByLabelText(/issue category/i, {}, { timeout: 5000 });
    fireEvent.change(categorySelect, { target: { value: 'STREETLIGHTS' } });

    const photoInput = screen.getByLabelText<HTMLInputElement>(/upload evidence photos/i);
    const dummyFile = new File(['png-bytes'], 'lamp.png', { type: 'image/png' });
    fireEvent.change(photoInput, { target: { files: [dummyFile] } });

    await waitFor(() => {
      expect(screen.getByAltText(/uploaded civic evidence thumbnail/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    expect(
      await screen.findByText(/interactive webgl map unavailable/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/jump to city/i), { target: { value: 'Bengaluru' } });
    fireEvent.click(await screen.findByRole('button', { name: /use my current gps/i }));
    await waitFor(() => {
      expect(screen.getByText(/±14m/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/active onboarded authority/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    fireEvent.change(screen.getByLabelText(/short issue summary/i), {
      target: { value: 'Broken streetlight near bus terminal' },
    });
    fireEvent.change(screen.getByLabelText(/detailed description/i), {
      target: {
        value: 'Three pole lights have been completely dark for over a week near platform 2.',
      },
    });
    fireEvent.change(screen.getByLabelText(/6-digit pin code/i), {
      target: { value: '560009' },
    });

    fireEvent.click(screen.getByRole('button', { name: /submit civic report/i }));

    expect(await screen.findByText(/report submitted successfully/i)).toBeInTheDocument();
    expect(screen.getByText('CC-2026-000042')).toBeInTheDocument();
  });

  it('saves reports offline and syncs queued reports cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: VERIFIED_USER }), { status: 200 }),
          );
        }
        if (url.endsWith('/issues')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, issue: SAMPLE_DETAIL }), { status: 201 }),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    renderAt('/report');
    fireEvent.click(await screen.findByRole('button', { name: /3\. details & submit/i }));

    fireEvent.change(screen.getByLabelText(/short issue summary/i), {
      target: { value: 'Open storm drain cover at lane 4' },
    });
    fireEvent.change(screen.getByLabelText(/detailed description/i), {
      target: {
        value: 'Drain cover cracked near the school crossing creating pedestrian risk.',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /save to offline queue/i }));

    expect(await screen.findByText(/offline reports ready to sync \(1\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /submit queued reports/i }));
    expect(await screen.findByText('CC-2026-000042')).toBeInTheDocument();
  });

  it('filters public issues list, views issue timeline detail, and loads /my-reports', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, user: VERIFIED_USER }), { status: 200 }),
        );
      }
      if (url.includes('/me/issues')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, items: [SAMPLE_ISSUE], page: 1, limit: 12, total: 1 }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/issues/CC-2026-000042/comments')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 }),
        );
      }
      if (url.includes('/issues/CC-2026-000042')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, issue: SAMPLE_DETAIL }), { status: 200 }),
        );
      }
      if (url.includes('/issues')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, items: [SAMPLE_ISSUE], page: 1, limit: 12, total: 1 }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/issues');
    expect(await screen.findByText('CC-2026-000042', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/reported by: anonymous/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/issue category/i), {
      target: { value: 'ROADS_POTHOLES' },
    });
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([arg]) =>
        typeof arg === 'string' ? arg : arg instanceof URL ? arg.href : arg.url,
      );
      expect(
        urls.some((u) => u.includes('/issues?') && u.includes('category=ROADS_POTHOLES')),
      ).toBe(true);
    });

    // Click through to Issue Detail Timeline
    fireEvent.click(await screen.findByRole('link', { name: SAMPLE_ISSUE.title }));
    expect(await screen.findByText(/audit history timeline/i)).toBeInTheDocument();
    expect(
      screen.getByText(/submitted and routed to bengaluru civic demo authority/i),
    ).toBeInTheDocument();

    // Navigate to My Reports
    fireEvent.click(screen.getByRole('link', { name: /my reports/i }));
    expect(
      await screen.findByRole('heading', { name: /my submitted reports/i }),
    ).toBeInTheDocument();
    expect(await screen.findByText('CC-2026-000042')).toBeInTheDocument();
  });

  it('handles corrupt offline storage safely, compresses images via canvas, and renders 404 for missing issue', async () => {
    window.localStorage.setItem('cc_issue_draft_v1', '{broken-json');
    window.localStorage.setItem('cc_issue_offline_queue_v1', '"not-an-array"');
    expect(loadDraft()).toBeNull();
    expect(loadQueuedReports()).toEqual([]);

    const saved = enqueueOfflineReport({
      title: 'Queued drain report',
      description: 'Blocked drain overflowing near the main market bus stop.',
      category: 'DRAINAGE_SEWAGE',
      severity: 'HIGH',
      coordinates: [77.59, 12.97],
      locationSource: 'MANUAL_PIN',
      address: {},
      anonymousDisplay: true,
    });
    expect(loadQueuedReports()).toHaveLength(1);
    expect(removeQueuedReport(saved.localId)).toEqual([]);
    clearDraft();

    // Test MIME normalization + canvas WebP compression path
    const bigBytes = new Uint8Array(2048);
    const bigFile = new File([bigBytes], 'photo.bmp', { type: 'image/bmp' });
    const mockClose = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 2000, height: 1000, close: mockClose })),
    );
    const ctxSpy = { drawImage: vi.fn() };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ctxSpy,
          toBlob: (cb: BlobCallback) => cb(new Blob(['tiny-webp'], { type: 'image/webp' })),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag);
    });

    const compressed = await compressIssueImage(bigFile);
    expect(compressed.contentType).toBe('image/webp');
    expect(compressed.compressedSize).toBeLessThan(compressed.originalSize);
    expect(mockClose).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();

    // Test 404 branch on missing issue detail
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(new Response(JSON.stringify({ ok: false }), { status: 401 }));
        }
        return Promise.resolve(
          new Response(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND' } }), {
            status: 404,
          }),
        );
      }),
    );

    renderAt('/issues/CC-2026-999999');
    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });
});
