// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';

describe('Web Jurisdiction & Authority Explorer (Phase 3)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('resolves active authority vs no-authority-onboarded presets on /explore', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
              status: 401,
            }),
          );
        }
        if (url.includes('/issues/map')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                mode: 'clusters',
                zoom: 4.5,
                totalInBbox: 0,
                capped: false,
                cellSizeDeg: 2,
                items: [],
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/geo/units')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                items: [{ id: 's1', type: 'STATE', code: '29', name: 'Karnataka', parentId: null }],
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/authorities')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                total: 1,
                items: [
                  {
                    id: 'a1',
                    name: 'Bengaluru Civic Demo Authority',
                    type: 'MUNICIPAL_CORPORATION',
                    stateName: 'Karnataka',
                    onboardingStatus: 'ACTIVE',
                    categories: ['ROADS_POTHOLES'],
                    defaultSlaHours: 48,
                  },
                ],
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/geo/resolve')) {
          const isPatna = url.includes('85.1376');
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                coordinates: isPatna ? [85.1376, 25.5941] : [77.5946, 12.9716],
                inIndiaBounds: true,
                jurisdiction: {
                  state: {
                    id: 's',
                    type: 'STATE',
                    code: isPatna ? '10' : '29',
                    name: isPatna ? 'Bihar' : 'Karnataka',
                    parentId: null,
                  },
                  district: {
                    id: 'd',
                    type: 'DISTRICT',
                    code: isPatna ? '212' : '525',
                    name: isPatna ? 'Patna' : 'Bengaluru Urban',
                    parentId: 's',
                  },
                  city: {
                    id: 'c',
                    type: 'CITY',
                    code: isPatna ? 'PAT' : 'BLR',
                    name: isPatna ? 'Patna' : 'Bengaluru',
                    parentId: 'd',
                  },
                  ward: null,
                },
                routing: isPatna
                  ? {
                      status: 'NO_AUTHORITY_ONBOARDED',
                      message: 'No authority onboarded yet.',
                      authority: null,
                      department: null,
                      candidateAuthorities: [],
                    }
                  : {
                      status: 'AUTHORITY_ACTIVE',
                      message: 'Routed to active onboarded authority.',
                      authority: {
                        id: 'a1',
                        name: 'Bengaluru Civic Demo Authority',
                        type: 'MUNICIPAL_CORPORATION',
                        stateName: 'Karnataka',
                        onboardingStatus: 'ACTIVE',
                        categories: ['ROADS_POTHOLES'],
                        defaultSlaHours: 48,
                      },
                      department: { id: 'dep1', name: 'Roads & Streetlights Division' },
                      candidateAuthorities: [],
                    },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/explore']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText(/states \/ uts loaded: 1/i, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /bengaluru \(demo active\)/i }));
    await waitFor(() => {
      expect(screen.getByText('Active Onboarded Authority')).toBeInTheDocument();
    });
    expect(screen.getByText(/roads & streetlights division/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /patna \(not onboarded\)/i }));
    await waitFor(() => {
      expect(screen.getByText('No Authority Onboarded Yet')).toBeInTheDocument();
    });
  });
});
