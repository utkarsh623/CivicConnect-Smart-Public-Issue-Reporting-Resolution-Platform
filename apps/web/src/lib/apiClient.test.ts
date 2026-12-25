// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './apiClient';

afterEach(() => {
  document.cookie = 'cc_csrf=; Max-Age=0; path=/';
  vi.unstubAllGlobals();
});

describe('API session recovery', () => {
  it('recovers from a stale sign-in cookie after key rotation and retries only once', async () => {
    document.cookie = 'cc_csrf=old; path=/';
    const calls: string[] = [];
    const send = vi.fn((path: string, init: RequestInit) => {
      if (path.endsWith('/auth/csrf')) {
        document.cookie = 'cc_csrf=fresh; path=/';
        return Promise.resolve(Response.json({ csrfToken: 'fresh' }));
      }
      calls.push(new Headers(init.headers).get('X-CSRF-Token') ?? '');
      return Promise.resolve(
        calls.length === 2
          ? Response.json({ ok: true })
          : Response.json({ error: { code: 'CSRF_INVALID' } }, { status: 403 }),
      );
    });
    vi.stubGlobal('fetch', send);
    const options = { method: 'POST', body: '{}' };
    expect((await apiFetch('/auth/login', options)).status).toBe(200);
    expect(calls).toEqual(['old', 'fresh']);
    await expect(apiFetch('/auth/login', options)).rejects.toMatchObject({ code: 'CSRF_INVALID' });
    expect(calls).toHaveLength(4);
  });

  it('never retries ordinary permission denials or report writes on a 403', async () => {
    document.cookie = 'cc_csrf=present; path=/';
    const send = vi.fn((path: string) =>
      Promise.resolve(
        Response.json(
          {
            error: { code: path.endsWith('/issues') ? 'CSRF_INVALID' : 'FORBIDDEN' },
          },
          { status: 403 },
        ),
      ),
    );
    vi.stubGlobal('fetch', send);
    for (const path of ['/auth/login', '/issues']) {
      await expect(apiFetch(path, { method: 'POST', body: '{}' })).rejects.toMatchObject({
        status: 403,
      });
    }
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('uses one refresh for concurrent 401s and retries writes with the new CSRF token', async () => {
    document.cookie = 'cc_csrf=before; path=/';
    const sent: (string | null)[] = [];
    let refreshes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init: RequestInit) => {
        const csrf = new Headers(init.headers).get('X-CSRF-Token');
        if (path.endsWith('/auth/refresh')) {
          refreshes++;
          document.cookie = 'cc_csrf=after; path=/';
          return Promise.resolve(Response.json({ ok: true }));
        }
        sent.push(csrf);
        return Promise.resolve(Response.json({}, { status: csrf === 'after' ? 200 : 401 }));
      }),
    );
    const results = await Promise.all([
      apiFetch('/a', { method: 'POST' }),
      apiFetch('/b', { method: 'PATCH' }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(refreshes).toBe(1);
    expect(sent).toEqual(['before', 'before', 'after', 'after']);
  });

  it('shares the first CSRF request and accepts no-content responses', async () => {
    let requests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string, init: RequestInit) => {
        if (path.endsWith('/auth/csrf')) {
          requests++;
          return Promise.resolve(Response.json({ csrfToken: 'token' }));
        }
        expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('token');
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    const results = await Promise.all([
      apiFetch('/a', { method: 'DELETE' }),
      apiFetch('/b', { method: 'DELETE' }),
    ]);
    expect(requests).toBe(1);
    expect(results[0]).toEqual({ status: 204, data: undefined });
  });

  it('releases a failed refresh and does not retry sign-in or return HTML as JSON', async () => {
    document.cookie = 'cc_csrf=t; path=/';
    const send = vi.fn((url: string) => {
      if (url.endsWith('/bad'))
        return Promise.resolve(new Response('<html></html>', { status: 502 }));
      return Promise.resolve(Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
    });
    vi.stubGlobal('fetch', send);
    for (const path of ['/a', '/b', '/auth/login']) {
      await expect(apiFetch(path)).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    }
    expect(send.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'))).toHaveLength(2);
    await expect(apiFetch('/bad')).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE' });
  });
});
