// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapIssuesResponse, NearbyIssuesResponse } from '@civicconnect/shared';
import { ISSUE_STATUSES } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';
import { IssuesMapCanvas, toGeoJsonFeatures } from './components/IssuesMapCanvas';
import { IssueStatusBadge } from './components/IssueStatusBadge';
import { formatDistance } from './lib/mapConfig';

const CLUSTER_RESPONSE: MapIssuesResponse = {
  ok: true,
  mode: 'clusters',
  zoom: 4.5,
  totalInBbox: 120,
  capped: true,
  cellSizeDeg: 2,
  items: [
    {
      type: 'cluster',
      id: 'c:2:38:6',
      coordinates: [77.59, 12.97],
      count: 120,
      dominantCategory: 'ROADS_POTHOLES',
    },
  ],
};

const NEARBY_RESPONSE: NearbyIssuesResponse = {
  ok: true,
  center: [77.5946, 12.9716],
  radiusM: 5000,
  page: 1,
  limit: 10,
  total: 2,
  items: [
    {
      id: 'n1',
      publicId: 'CC-2026-000101',
      title: 'Pothole near MG Road metro',
      description: 'Deep pothole slowing down morning buses.',
      category: 'ROADS_POTHOLES',
      severity: 'HIGH',
      status: 'SUBMITTED',
      location: { type: 'Point', coordinates: [77.596, 12.973] },
      address: {
        state: 'Karnataka',
        district: 'Bengaluru Urban',
        city: 'Bengaluru',
        locality: 'MG Road',
        pincode: '560001',
      },
      images: [],
      routingStatus: 'AUTHORITY_ACTIVE',
      authority: null,
      departmentName: null,
      reporter: { displayName: 'Anonymous', isAnonymous: true },
      affectedCount: 3,
      priorityScore: 60,
      slaDueAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      distanceM: 450,
    },
    {
      id: 'n2',
      publicId: 'CC-2026-000102',
      title: 'Water leak on residency lane',
      description: 'Continuous pipe seepage flooding footpath.',
      category: 'WATER_SUPPLY',
      severity: 'MEDIUM',
      status: 'SUBMITTED',
      location: { type: 'Point', coordinates: [77.61, 12.98] },
      address: {
        state: 'Karnataka',
        district: 'Bengaluru Urban',
        city: 'Bengaluru',
        locality: 'Ashok Nagar',
        pincode: '560025',
      },
      images: [],
      routingStatus: 'AUTHORITY_ACTIVE',
      authority: null,
      departmentName: null,
      reporter: { displayName: 'Asha', isAnonymous: false },
      affectedCount: 1,
      priorityScore: 45,
      slaDueAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      distanceM: 2300,
    },
  ],
};

describe('Web Phase 5 Explore Map, Heatmap Toggle, Near Me & List Switch', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders clustered map fallback with OSM attribution, toggles heat/list, and runs near-me search', async () => {
    vi.stubGlobal('navigator', {
      onLine: true,
      language: 'en-IN',
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
      geolocation: {
        getCurrentPosition: (ok: PositionCallback) => {
          ok({
            coords: {
              longitude: 77.5946,
              latitude: 12.9716,
              accuracy: 10,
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
          new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
            status: 401,
          }),
        );
      }
      if (url.includes('/issues/map')) {
        const isHeat = url.includes('mode=heat');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...CLUSTER_RESPONSE,
              mode: isHeat ? 'heat' : 'clusters',
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/issues/nearby')) {
        return Promise.resolve(new Response(JSON.stringify(NEARBY_RESPONSE), { status: 200 }));
      }
      if (url.includes('/issues?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              items: NEARBY_RESPONSE.items.slice(0, 1),
              page: 1,
              limit: 12,
              total: 1,
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/geo/units')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 }),
        );
      }
      if (url.includes('/authorities')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, items: [], total: 0 }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/explore']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText(/120 reports in map view/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByText(/showing top capped items/i)).toBeInTheDocument();
    expect(
      await screen.findByText(/data from openstreetmap/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    // Switch to Heatmap mode
    fireEvent.click(screen.getByRole('button', { name: /heatmap/i }));
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([arg]) =>
        typeof arg === 'string' ? arg : arg instanceof URL ? arg.href : arg.url,
      );
      expect(urls.some((u) => u.includes('/issues/map') && u.includes('mode=heat'))).toBe(true);
    });

    // Click Near me -> triggers /issues/nearby with formatted distances
    fireEvent.click(screen.getByRole('button', { name: /near me/i }));
    expect(await screen.findByText(/2 reports within 5\.0 km/i)).toBeInTheDocument();
    expect(screen.getByText('450 m')).toBeInTheDocument();
    expect(screen.getByText('2.3 km')).toBeInTheDocument();

    // Switch to City jump (Bengaluru)
    fireEvent.change(screen.getByLabelText(/jump to city/i), { target: { value: 'Bengaluru' } });
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([arg]) =>
        typeof arg === 'string' ? arg : arg instanceof URL ? arg.href : arg.url,
      );
      expect(urls.some((u) => u.includes('/issues/map') && u.includes('city=Bengaluru'))).toBe(
        true,
      );
    });

    // Switch to List view
    fireEvent.click(screen.getByRole('button', { name: /list view/i }));
    expect(await screen.findByText(/open full paginated public list/i)).toBeInTheDocument();

    // Exercise share link + category, status, severity, radius filters and reset to All India
    fireEvent.click(screen.getByRole('button', { name: /share link/i }));
    expect(await screen.findByText(/link copied/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/issue category/i), {
      target: { value: 'ROADS_POTHOLES' },
    });
    fireEvent.change(screen.getByLabelText(/^status$/i), { target: { value: 'SUBMITTED' } });
    fireEvent.change(screen.getByLabelText(/urgency \/ severity/i), { target: { value: 'HIGH' } });
    fireEvent.change(screen.getByLabelText(/nearby radius/i), { target: { value: '10000' } });
    fireEvent.change(screen.getByLabelText(/jump to city/i), { target: { value: '' } });
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([arg]) =>
        typeof arg === 'string' ? arg : arg instanceof URL ? arg.href : arg.url,
      );
      expect(urls.some((u) => u.includes('radius=10000'))).toBe(true);
    });
  }, 15_000);

  it('converts cluster and point features to GeoJSON, renders point fallback links, and shows all status badges', () => {
    const pointResponse: MapIssuesResponse = {
      ok: true,
      mode: 'points',
      zoom: 13,
      totalInBbox: 1,
      capped: false,
      cellSizeDeg: null,
      items: [
        {
          type: 'point',
          id: 'p1',
          publicId: 'CC-2026-000555',
          title: 'Dark junction lamp',
          category: 'STREETLIGHTS',
          severity: 'HIGH',
          status: 'IN_PROGRESS',
          coordinates: [77.59, 12.97],
          city: 'Bengaluru',
          routingStatus: 'AUTHORITY_ACTIVE',
        },
      ],
    };

    const collection = toGeoJsonFeatures([...CLUSTER_RESPONSE.items, ...pointResponse.items]);
    expect(collection.features).toHaveLength(2);
    expect(collection.features[0]?.properties.kind).toBe('cluster');
    expect(collection.features[1]?.properties.kind).toBe('point');
    expect(formatDistance(300)).toBe('300 m');
    expect(formatDistance(1500)).toBe('1.5 km');

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter>
          <IssuesMapCanvas
            data={pointResponse}
            layerMode="clusters"
            onViewportChange={() => undefined}
          />
          <div>
            {ISSUE_STATUSES.map((st) => (
              <IssueStatusBadge key={st} status={st} />
            ))}
          </div>
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      screen.getByRole('link', { name: /CC-2026-000555: Dark junction lamp/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Under Review')).toBeInTheDocument();
    expect(screen.getByText('Resolved')).toBeInTheDocument();
    expect(screen.getByText('Reopened')).toBeInTheDocument();
  });
});
