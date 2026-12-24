// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders, createAppQueryClient } from './providers';
import { AppRoutes } from './router';
import { setAppLanguage } from '../lib/i18n';

function renderAt(initialRoute = '/') {
  const queryClient = createAppQueryClient({ retry: false });
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('CivicConnect Web Phase 1 shell', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
    await setAppLanguage('en');

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.endsWith('/meta')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                appName: 'CivicConnect',
                tagline: 'Report. Track. Resolve.',
                disclosure: 'Independent platform',
                emergencyNotice: 'Call 112',
                environment: 'development',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith('/ready')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                service: 'civicconnect-api',
                checks: { mongo: 'up', redis: 'up' },
                timestamp: new Date().toISOString(),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/issues?')) {
          return Promise.resolve(Response.json({ items: [], total: 0, page: 1, limit: 3 }));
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
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/geo/units')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, items: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.includes('/authorities')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, items: [], total: 0 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: false }), { status: 404 }));
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders honest disclosure, 112 emergency banner, and live proxy status', async () => {
    renderAt('/');

    expect(screen.getByRole('note')).toHaveTextContent(/not an official government service/i);
    expect(screen.getByRole('region', { name: /emergency notice/i })).toHaveTextContent(/112/);

    expect(await screen.findByText(/no public reports yet/i)).toBeInTheDocument();
    expect(screen.queryByText('MongoDB')).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /service status/i }));
    await waitFor(() => {
      expect(screen.getByText('development')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Connected')).toHaveLength(2);
  });

  it('opens a filtered feed from home without interpreting keywords as URL parameters', async () => {
    renderAt('/');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  Water & roads  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByLabelText(/search title/i, {}, { timeout: 5000 })).toHaveValue(
      'Water & roads',
    );
  });

  it('closes the mobile menu on Escape and link selection', async () => {
    renderAt('/');
    const menu = screen.getByRole('button', { name: 'Open menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    expect(menu).toHaveAccessibleName('Close menu');
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    const about = screen.getByRole('link', { name: 'About & Privacy' });
    fireEvent.keyDown(about, { key: 'Escape' });
    expect(menu).toHaveFocus();
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    fireEvent.click(about);
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(
      await screen.findByRole('heading', { name: /about, transparency/i }),
    ).toBeInTheDocument();
  });

  it('switches language between English and Hindi and toggles dark theme', async () => {
    renderAt('/');

    const langBtn = screen.getByRole('button', { name: /switch language to hindi/i });
    fireEvent.click(langBtn);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'भारत के लिए पारदर्शी नागरिक समस्या रिपोर्टिंग' }),
      ).toBeInTheDocument();
    });

    const themeBtn = screen.getByRole('button', { name: /switch to dark mode/i });
    fireEvent.click(themeBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('renders 404 view on unknown route and navigates placeholder routes', async () => {
    renderAt('/does-not-exist');
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /explore issues/i }));
    expect(
      await screen.findByRole('heading', { name: /explore civic issues/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Report Issue' }));
    expect(
      await screen.findByRole('heading', { name: /report a civic issue/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /about & privacy/i }));
    expect(
      await screen.findByRole('heading', { name: /about, transparency/i }),
    ).toBeInTheDocument();
  });

  it('shows degraded readiness, handles API failures with retry, and resets ErrorBoundary', async () => {
    let failMeta = true;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.endsWith('/meta')) {
          if (failMeta) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ok: false,
                  requestId: 'req-err-1',
                  error: { code: 'BAD_GATEWAY', message: 'Proxy down' },
                }),
                { status: 502, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                appName: 'CivicConnect',
                tagline: 'Report. Track. Resolve.',
                disclosure: 'Independent platform',
                emergencyNotice: 'Call 112',
                environment: 'test',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: false,
              service: 'civicconnect-api',
              checks: { mongo: 'down', redis: 'down' },
              timestamp: new Date().toISOString(),
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }),
    );

    renderAt('/status');

    await waitFor(() => {
      expect(screen.getByText(/could not reach api through the proxy/i)).toBeInTheDocument();
    });

    failMeta = false;
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Degraded (dependencies offline)')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Offline')).toHaveLength(2);
  });

  it('requests a fresh page only on user retry of a failed route import', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reload = vi.fn();
    function MissingRoute(): never {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/old.js');
    }
    try {
      render(
        <AppProviders queryClient={createAppQueryClient()}>
          <MissingRoute />
        </AppProviders>,
      );
      vi.stubGlobal(
        'window',
        new Proxy(window, {
          get(target, prop): unknown {
            return prop === 'location' ? { reload } : Reflect.get(target, prop);
          },
        }),
      );
      expect(reload).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: /try again/i }));
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      spy.mockRestore();
    }
  });

  it('catches render errors inside ErrorBoundary and supports reset', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let shouldThrow = true;
    function ConditionalBomb() {
      if (shouldThrow) {
        throw new Error('boom');
      }
      return <p>Recovered cleanly</p>;
    }

    render(
      <AppProviders queryClient={createAppQueryClient()}>
        <ConditionalBomb />
      </AppProviders>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i);
    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(screen.getByText('Recovered cleanly')).toBeInTheDocument();
    spy.mockRestore();
  });
});
