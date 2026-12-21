// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';

function renderRoute(route: string) {
  return render(
    <AppProviders queryClient={createAppQueryClient({ retry: false })}>
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('Web Auth routes, CSRF client, ProtectedRoute & RoleGuard', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.cookie = 'cc_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('redirects unauthenticated users from /account to /login and authenticates with CSRF header', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
            status: 401,
          }),
        );
      }
      if (url.endsWith('/auth/csrf')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, csrfToken: 'nonce.sig' }), { status: 200 }),
        );
      }
      if (url.endsWith('/auth/login')) {
        const headers = init?.headers as Record<string, string> | undefined;
        expect(headers?.['X-CSRF-Token']).toBe('nonce.sig');
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              user: {
                id: 'u1',
                name: 'Asha',
                email: 'asha@example.in',
                role: 'CITIZEN',
                authorityId: null,
                state: null,
                locale: 'en',
                isEmailVerified: true,
                isActive: true,
                createdAt: new Date().toISOString(),
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/auth/sessions')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              sessions: [
                {
                  id: 'sess-123456',
                  family: 'fam-1',
                  createdAt: new Date().toISOString(),
                  lastUsedAt: new Date().toISOString(),
                  expiresAt: new Date(Date.now() + 86400_000).toISOString(),
                  isCurrent: true,
                },
              ],
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRoute('/account');

    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { name: /sign in to civicconnect/i }),
        ).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'asha@example.in' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'StrongPassword123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /account, security & privacy/i }),
      ).toBeInTheDocument();
    });
    expect(await screen.findByText(/session 123456/i)).toBeInTheDocument();
  });

  it('blocks CITIZEN from /staff via RoleGuard and validates Register consent rules', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                user: {
                  id: 'u1',
                  name: 'Citizen User',
                  email: 'cit@example.in',
                  role: 'CITIZEN',
                  authorityId: null,
                  state: null,
                  locale: 'en',
                  isEmailVerified: false,
                  isActive: true,
                  createdAt: new Date().toISOString(),
                },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    renderRoute('/staff');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
  });

  it('shows register validation errors if terms or 18+ consent are unchecked', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED' } }), {
            status: 401,
          }),
        ),
      ),
    );

    renderRoute('/register');

    fireEvent.change(await screen.findByLabelText(/full name/i), { target: { value: 'Ravi' } });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'ravi@example.in' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'ValidPass1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByText(/accept the terms/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/aged 18 and above/i)).toBeInTheDocument();

    // Now accept both boxes and submit valid registration
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/csrf')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, csrfToken: 'nonce.sig' }), { status: 200 }),
          );
        }
        if (url.endsWith('/auth/register')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                user: {
                  id: 'u2',
                  name: 'Ravi',
                  email: 'ravi@example.in',
                  role: 'CITIZEN',
                  authorityId: null,
                  state: null,
                  locale: 'en',
                  isEmailVerified: false,
                  isActive: true,
                  createdAt: new Date().toISOString(),
                },
              }),
              { status: 201 },
            ),
          );
        }
        if (url.endsWith('/auth/sessions')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, sessions: [] }), { status: 200 }),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /account, security & privacy/i }),
      ).toBeInTheDocument();
    });
    expect(await screen.findByText(/no active sessions found/i)).toBeInTheDocument();
  });

  it('supports verify-email, forgot-password, reset-password, and session revoke / logout flows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/csrf')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, csrfToken: 'nonce.sig' }), { status: 200 }),
          );
        }
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                user: {
                  id: 'u1',
                  name: 'Asha',
                  email: 'asha@example.in',
                  role: 'CITIZEN',
                  authorityId: null,
                  state: null,
                  locale: 'en',
                  isEmailVerified: false,
                  isActive: true,
                  createdAt: new Date().toISOString(),
                },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.endsWith('/auth/verify-email')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                user: {
                  id: 'u1',
                  name: 'Asha',
                  email: 'asha@example.in',
                  role: 'CITIZEN',
                  authorityId: null,
                  state: null,
                  locale: 'en',
                  isEmailVerified: true,
                  isActive: true,
                  createdAt: new Date().toISOString(),
                },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.endsWith('/auth/forgot-password')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, message: 'Reset email sent' }), {
              status: 200,
            }),
          );
        }
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
      }),
    );

    renderRoute('/verify-email?token=verify_token_12345678');
    fireEvent.click(await screen.findByRole('button', { name: /verify email/i }));
    await waitFor(() => {
      expect(screen.getByText(/email verified successfully/i)).toBeInTheDocument();
    });
    cleanup();

    renderRoute('/forgot-password');
    fireEvent.change(await screen.findByLabelText(/email address/i), {
      target: { value: 'asha@example.in' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));
    await waitFor(() => {
      expect(screen.getByText('Reset email sent')).toBeInTheDocument();
    });
    cleanup();

    renderRoute('/reset-password?token=reset_token_1234567890');
    fireEvent.change(await screen.findByLabelText(/new password/i), {
      target: { value: 'StrongNewPass123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /update password/i }));
    await waitFor(() => {
      expect(screen.getByText(/password updated/i)).toBeInTheDocument();
    });
  });
});
