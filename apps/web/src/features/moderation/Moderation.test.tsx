// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModerationQueueResponse } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';

vi.mock('socket.io-client', () => ({
  io: () => ({ on: vi.fn(), disconnect: vi.fn() }),
}));

const MODERATOR = {
  id: 'mod1',
  name: 'Moderator',
  email: 'mod@example.in',
  role: 'MODERATOR',
  authorityId: null,
  state: null,
  locale: 'en',
  isEmailVerified: true,
  isActive: true,
  createdAt: new Date().toISOString(),
};

const QUEUE: ModerationQueueResponse = {
  ok: true,
  page: 1,
  limit: 30,
  total: 1,
  items: [
    {
      id: 'rep1',
      targetType: 'ISSUE',
      targetId: 'iss1',
      issuePublicId: 'CC-2026-000123',
      targetSummary: 'Flagged spam issue',
      reason: 'SPAM_OR_SCAM',
      details: 'Commercial ad link',
      status: 'PENDING',
      decidedByRole: null,
      decisionNote: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    },
  ],
};

describe('Web Phase 9 Moderation Queue & Legal / Error Pages', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.cookie = 'cc_csrf=tok; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders /moderation queue and applies Hide content decision', async () => {
    let decided = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: MODERATOR }), { status: 200 }),
          );
        }
        if (url.includes('/moderation/rep1/decision') && init?.method === 'POST') {
          decided = true;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                report: { ...QUEUE.items[0], status: 'CONTENT_HIDDEN' },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/moderation/queue')) {
          return Promise.resolve(new Response(JSON.stringify(QUEUE), { status: 200 }));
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
        <MemoryRouter initialEntries={['/moderation']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText('Content Moderation Queue', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Flagged spam issue')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/decision note/i), {
      target: { value: 'Verified spam' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^dismiss$/i }));
    await waitFor(() => {
      expect(decided).toBe(true);
    });
    fireEvent.click(screen.getByRole('button', { name: /restore/i }));
    fireEvent.click(screen.getByRole('button', { name: /suspend user/i }));
    fireEvent.click(screen.getByRole('button', { name: /hide content/i }));
    expect(await screen.findByText(/HIDE_CONTENT/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/filter status/i), { target: { value: 'DISMISSED' } });
  }, 15_000);

  it('renders legal draft notice on /privacy and accessible /error page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: false }), { status: 401 }))),
    );

    const { unmount } = render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/privacy']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();
    expect(screen.getByText(/map pin are public/i)).toBeInTheDocument();
    expect(screen.getByText(/clearing site data/i)).toBeInTheDocument();
    expect(screen.getByText(/withdrawal records can remain stored/i)).toBeInTheDocument();
    expect(screen.getByText(/encrypted database backups/i)).toBeInTheDocument();
    expect(screen.getByText(/legal review before public launch/i)).toBeInTheDocument();
    unmount();

    for (const [route, heading] of [
      ['/terms', 'Terms of Service'],
      ['/community-guidelines', 'Community Guidelines'],
      ['/accessibility', 'Accessibility Statement'],
      ['/about', 'About, Transparency & DPDP Privacy'],
    ] as const) {
      const view = render(
        <AppProviders queryClient={createAppQueryClient({ retry: false })}>
          <MemoryRouter initialEntries={[route]}>
            <AppRoutes />
          </MemoryRouter>
        </AppProviders>,
      );
      expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
      view.unmount();
    }

    render(
      <AppProviders queryClient={createAppQueryClient({ retry: false })}>
        <MemoryRouter initialEntries={['/error']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/service temporarily unavailable/i);
  });
});
