// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicIssueDetail, PublicIssueSummary } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';
import { compressIssueImage } from './lib/imageCompress';
import {
  clearDraft,
  createInitialDraft,
  saveDraft,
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    delete window.turnstile;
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

    const view = renderAt('/report');
    fireEvent.click(await screen.findByRole('button', { name: /3\. details & submit/i }));
    expect(screen.getByRole('button', { name: /2\. Location pin/i })).toHaveFocus();
    expect(screen.getByLabelText(/longitude/i)).toHaveValue('');
    expect(screen.getByLabelText(/latitude/i)).toHaveValue('');
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a location');
    expect(screen.queryByLabelText(/short issue summary/i)).toBeNull();
    fireEvent.change(screen.getByLabelText(/jump to city/i), { target: { value: 'Mumbai' } });
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByRole('button', { name: /3\. Details & Submit/i })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText(/jump to city/i)).toHaveValue('Mumbai');
    fireEvent.change(screen.getByLabelText(/longitude/i), { target: { value: '72.89' } });
    expect(screen.getByLabelText(/jump to city/i)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /Mumbai \(Listed Only\)/i }));
    expect(screen.getByLabelText(/jump to city/i)).toHaveValue('Mumbai');
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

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

    expect(loadQueuedReports(VERIFIED_USER.id)[0]?.payload.coordinates).toEqual([72.8777, 19.076]);
    expect(loadDraft(VERIFIED_USER.id)).toBeNull();
    view.unmount();
    renderAt('/report');
    fireEvent.click(await screen.findByRole('button', { name: /submit queued reports/i }));
    expect(await screen.findByText('CC-2026-000042')).toBeInTheDocument();
  });

  it('keeps verified photos across reload, offline save and sync, without clearing the next draft', async () => {
    const image = {
      objectKey: 'issues/2026/u-asha/clean.webp',
      url: '/photo.webp',
      thumbUrl: '/thumb.webp',
      exifPresent: false,
    };
    const draft = {
      ...createInitialDraft(),
      step: 3 as const,
      lng: '77.59',
      lat: '12.97',
      title: SAMPLE_ISSUE.title,
      description: SAMPLE_ISSUE.description,
      images: [image],
    };
    saveDraft(draft, VERIFIED_USER.id);
    const submitted: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/issues') && init?.method === 'POST') {
          if (typeof init.body === 'string') submitted.push(JSON.parse(init.body));
          return Promise.resolve(Response.json({ issue: SAMPLE_DETAIL }));
        }
        return Promise.resolve(Response.json({ user: VERIFIED_USER }));
      }),
    );
    const view = renderAt('/report');
    fireEvent.click(await screen.findByRole('button', { name: /save to offline queue/i }));
    expect(loadQueuedReports(VERIFIED_USER.id)[0]?.payload.images).toEqual([image]);
    expect(loadQueuedReports('another-user')).toEqual([]);
    expect(screen.queryByAltText(/uploaded civic evidence/i)).toBeNull();
    view.unmount();
    saveDraft({ ...draft, title: 'A second issue', images: [] }, VERIFIED_USER.id);
    renderAt('/report');
    fireEvent.click(await screen.findByRole('button', { name: /submit queued reports/i }));
    expect(await screen.findByText(SAMPLE_DETAIL.publicId)).toBeInTheDocument();
    expect(submitted).toEqual([expect.objectContaining({ images: [image] })]);
    expect(loadQueuedReports(VERIFIED_USER.id)).toEqual([]);
    expect(screen.getByLabelText(/short issue summary/i)).toHaveValue('A second issue');
  });

  it('retains the form when the browser refuses to save a report', async () => {
    saveDraft(
      {
        ...createInitialDraft(),
        step: 3,
        lng: '77.59',
        lat: '12.97',
        title: SAMPLE_ISSUE.title,
        description: SAMPLE_ISSUE.description,
      },
      VERIFIED_USER.id,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ user: VERIFIED_USER }))),
    );
    renderAt('/report');
    const save = await screen.findByRole('button', { name: /save to offline queue/i });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    fireEvent.click(save);
    expect(screen.getByText(/could not save to the offline queue/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/short issue summary/i)).toHaveValue(SAMPLE_ISSUE.title);
    expect(loadQueuedReports(VERIFIED_USER.id)).toEqual([]);
  });

  it('restores old text-only reports and ignores malformed records', () => {
    const legacy = {
      localId: 'old',
      savedAt: '2026-01-01',
      payload: {
        category: 'STREETLIGHTS',
        title: SAMPLE_ISSUE.title,
        description: SAMPLE_ISSUE.description,
        coordinates: [77.59, 12.97],
        locationSource: 'GPS',
      },
    };
    localStorage.setItem('cc_issue_offline_queue_v1', JSON.stringify([null, {}, legacy]));
    expect(loadQueuedReports(VERIFIED_USER.id).map((entry) => entry.payload.images)).toEqual([[]]);
    localStorage.setItem(
      'cc_issue_draft_v1',
      JSON.stringify({ step: 3, lng: '77.5946', lat: '12.9716', title: SAMPLE_ISSUE.title }),
    );
    expect(loadDraft()).toMatchObject({ step: 2, lng: '', lat: '', title: SAMPLE_ISSUE.title });
    localStorage.setItem('cc_issue_draft_v1', JSON.stringify({ step: 1, title: 42 }));
    expect(loadDraft()).toBeNull();
  });

  it('shows the draft confirmation after the first saved edit and clears it on discard', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ user: VERIFIED_USER }))),
    );
    renderAt('/report');
    const category = await screen.findByLabelText(/issue category/i);
    expect(screen.queryByText(/draft auto-saved/i)).toBeNull();
    fireEvent.change(category, { target: { value: 'STREETLIGHTS' } });
    expect(await screen.findByText(/draft auto-saved/i)).toBeInTheDocument();
    expect(loadDraft(VERIFIED_USER.id)?.category).toBe('STREETLIGHTS');
    fireEvent.click(screen.getByRole('button', { name: /discard draft/i }));
    expect(screen.queryByText(/draft auto-saved/i)).toBeNull();
    expect(loadDraft(VERIFIED_USER.id)).toBeNull();
  });

  it('refreshes the queue across tabs and drops stale CAPTCHA callbacks on reconnect', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-site');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ user: VERIFIED_USER }))),
    );
    const callbacks: Array<(token: string) => void> = [];
    window.turnstile = {
      render: (_, options) => {
        callbacks.push(options.callback);
        return 'widget-' + callbacks.length;
      },
      remove: vi.fn(),
      reset: vi.fn(),
    };
    renderAt('/report');
    await screen.findByLabelText(/issue category/i);
    const entry = enqueueOfflineReport(
      {
        title: SAMPLE_ISSUE.title,
        description: SAMPLE_ISSUE.description,
        category: 'STREETLIGHTS',
        severity: 'HIGH',
        coordinates: [77.59, 12.97],
        locationSource: 'GPS',
        address: {},
        images: [],
        anonymousDisplay: true,
      },
      VERIFIED_USER.id,
    );
    const update = () =>
      fireEvent(
        window,
        new StorageEvent('storage', { key: 'cc_issue_offline_queue_v1:' + VERIFIED_USER.id }),
      );
    update();
    const sync = await screen.findByRole('button', { name: /submit next report/i });
    await waitFor(() => expect(callbacks).toHaveLength(1));
    act(() => callbacks[0]?.('old'));
    expect(sync).toBeEnabled();
    fireEvent(window, new Event('offline'));
    expect(screen.queryByTestId('turnstile-container')).toBeNull();
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(callbacks).toHaveLength(2));
    act(() => callbacks[0]?.('late'));
    expect(sync).toBeDisabled();
    act(() => callbacks[1]?.('fresh'));
    expect(sync).toBeEnabled();
    removeQueuedReport(entry.localId, VERIFIED_USER.id);
    update();
    expect(screen.queryByText(SAMPLE_ISSUE.title)).toBeNull();
    expect(sync).not.toBeInTheDocument();
  });

  it('requires a fresh challenge after a failed sync and submits just one queued report per token', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-site');
    let complete: (token: string) => void = () => undefined;
    const reset = vi.fn();
    window.turnstile = {
      render: (_, options) => {
        complete = options.callback;
        return 'queue-challenge';
      },
      remove: vi.fn(),
      reset,
    };
    for (const title of ['First report', 'Second report']) {
      enqueueOfflineReport(
        {
          title,
          description: SAMPLE_ISSUE.description,
          category: 'STREETLIGHTS',
          severity: 'HIGH',
          coordinates: [77.59, 12.97],
          locationSource: 'GPS',
          address: {},
          images: [],
          anonymousDisplay: true,
        },
        VERIFIED_USER.id,
      );
    }
    const tokens: (string | null)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url.endsWith('/issues') && init?.method === 'POST') {
          tokens.push(new Headers(init.headers).get('X-Captcha-Token'));
          return Promise.resolve(
            tokens.length === 1
              ? Response.json({ ok: false }, { status: 503 })
              : Response.json({ issue: SAMPLE_DETAIL }),
          );
        }
        return Promise.resolve(Response.json({ user: VERIFIED_USER }));
      }),
    );
    renderAt('/report');
    const sync = await screen.findByRole('button', { name: /submit next report/i });
    expect(sync).toBeDisabled();
    act(() => complete('challenge-one'));
    fireEvent.click(sync);
    expect(await screen.findByText(/sync stopped/i)).toBeInTheDocument();
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    expect(sync).toBeDisabled();
    expect(loadQueuedReports(VERIFIED_USER.id)).toHaveLength(2);
    act(() => complete('challenge-two'));
    fireEvent.click(sync);
    expect(await screen.findByText(SAMPLE_DETAIL.publicId)).toBeInTheDocument();
    expect(tokens).toEqual(['challenge-one', 'challenge-two']);
    expect(loadQueuedReports(VERIFIED_USER.id).map((r) => r.payload.title)).toEqual([
      'Second report',
    ]);
    expect(sync).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(loadQueuedReports(VERIFIED_USER.id)).toEqual([]);
  });

  it('does not post twice when local queue removal fails after success', async () => {
    enqueueOfflineReport(
      {
        title: SAMPLE_ISSUE.title,
        description: SAMPLE_ISSUE.description,
        category: 'STREETLIGHTS',
        severity: 'HIGH',
        coordinates: [77.59, 12.97],
        locationSource: 'GPS',
        address: {},
        images: [],
        anonymousDisplay: true,
      },
      VERIFIED_USER.id,
    );
    const post = vi.fn(() => Promise.resolve(Response.json({ issue: SAMPLE_DETAIL })));
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        url.endsWith('/issues') ? post() : Promise.resolve(Response.json({ user: VERIFIED_USER })),
      ),
    );
    renderAt('/report');
    const sync = await screen.findByRole('button', { name: /submit queued reports/i });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    fireEvent.click(sync);
    expect(await screen.findByText(/could not remove the saved copy/i)).toBeInTheDocument();
    fireEvent.click(sync);
    await waitFor(() => expect(loadQueuedReports(VERIFIED_USER.id)).toHaveLength(0));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('clears stale duplicate matches when a report is edited', async () => {
    saveDraft({
      ...createInitialDraft(),
      step: 3,
      lng: '77.59',
      lat: '12.97',
      title: SAMPLE_ISSUE.title,
      description: SAMPLE_ISSUE.description,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.endsWith('/issues/check-duplicates'))
          return Promise.resolve(
            Response.json({
              candidates: [
                {
                  issueId: '42',
                  title: SAMPLE_ISSUE.title,
                  publicId: SAMPLE_ISSUE.publicId,
                  distanceM: 23,
                  score: 0.91,
                },
              ],
            }),
          );
        return Promise.resolve(Response.json({ user: VERIFIED_USER }));
      }),
    );
    renderAt('/report');
    fireEvent.click(
      await screen.findByRole('button', { name: /check for similar nearby reports/i }),
    );
    expect(await screen.findByText(/is this the same issue/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/short issue summary/i), {
      target: { value: 'Fallen tree' },
    });
    expect(screen.queryByText(/is this the same issue/i)).toBeNull();
    expect(loadDraft()).toBeNull();
    expect(loadDraft(VERIFIED_USER.id)?.title).toBe('Fallen tree');
  });

  it('opens a tracking ID from home and lets residents retry a temporary failure', async () => {
    let unavailable = true;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.endsWith('/' + SAMPLE_ISSUE.publicId))
          return Promise.resolve(
            unavailable
              ? new Response('Offline', { status: 503 })
              : Response.json({ issue: SAMPLE_DETAIL }),
          );
        if (url.includes('/issues?'))
          return Promise.resolve(
            Response.json({ items: [SAMPLE_ISSUE], total: 1, page: 1, limit: 3 }),
          );
        return Promise.resolve(Response.json({ user: VERIFIED_USER, items: [] }));
      }),
    );
    renderAt('/');
    expect(await screen.findByRole('link', { name: SAMPLE_ISSUE.title })).toHaveAttribute(
      'href',
      '/issues/' + SAMPLE_ISSUE.publicId,
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' cc-2026-000042 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const retry = await screen.findByRole('button', { name: 'Retry' }, { timeout: 5000 });
    expect(screen.queryByRole('heading', { name: /page not found/i })).toBeNull();
    unavailable = false;
    fireEvent.click(retry);
    expect(await screen.findByText(/audit history timeline/i)).toBeInTheDocument();
  });

  it('updates My Reports when another tab queues and then syncs a report', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          Response.json(
            url.endsWith('/auth/me') ? { user: VERIFIED_USER } : { items: [], total: 0 },
          ),
        ),
      ),
    );
    renderAt('/my-reports');
    await screen.findByRole('heading', { name: /my submitted reports/i });
    const entry = enqueueOfflineReport(
      {
        title: SAMPLE_ISSUE.title,
        description: SAMPLE_ISSUE.description,
        category: 'STREETLIGHTS',
        severity: 'HIGH',
        coordinates: [77.59, 12.97],
        locationSource: 'GPS',
        address: {},
        images: [],
        anonymousDisplay: true,
      },
      VERIFIED_USER.id,
    );
    const key = 'cc_issue_offline_queue_v1:' + VERIFIED_USER.id;
    fireEvent(window, new StorageEvent('storage', { key }));
    expect(await screen.findByText(/offline reports ready to sync: 1/i)).toBeInTheDocument();
    removeQueuedReport(entry.localId, VERIFIED_USER.id);
    fireEvent(window, new StorageEvent('storage', { key }));
    expect(screen.queryByText(/offline reports ready to sync/i)).toBeNull();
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
      images: [],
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
    let supportsWebp = true;
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ctxSpy,
          toBlob: (cb: BlobCallback, type: string) =>
            cb(
              new Blob(['tiny'], {
                type: !supportsWebp && type === 'image/webp' ? 'image/png' : type,
              }),
            ),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag);
    });

    const compressed = await compressIssueImage(bigFile);
    expect(compressed.contentType).toBe('image/webp');
    expect(compressed.compressedSize).toBeLessThan(compressed.originalSize);
    expect(mockClose).toHaveBeenCalledTimes(1);
    supportsWebp = false;
    const fallback = await compressIssueImage(bigFile);
    expect(fallback.contentType).toBe('image/jpeg');
    expect(fallback.blob.type).toBe(fallback.contentType);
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
