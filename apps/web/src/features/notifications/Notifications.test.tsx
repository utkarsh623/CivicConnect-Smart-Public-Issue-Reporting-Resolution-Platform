// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicNotification } from '@civicconnect/shared';
import { AppProviders, createAppQueryClient } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { setAppLanguage } from '../../lib/i18n';

const socketHandlers = new Map<string, (...args: unknown[]) => void>();

vi.mock('socket.io-client', () => ({
  io: () => ({
    on: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      socketHandlers.set(event, cb);
    }),
    disconnect: vi.fn(),
  }),
}));

const USER = {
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
};

const SAMPLE_NOTIF: PublicNotification = {
  id: 'n1',
  issueId: 'iss1',
  issuePublicId: 'CC-2026-000011',
  type: 'issue.resolved',
  title: 'Status Updated (RESOLVED): CC-2026-000011',
  body: 'Pothole repaired with proof photo.',
  readAt: null,
  createdAt: new Date().toISOString(),
  channels: { inApp: true, emailQueued: true },
};

describe('Web Phase 7 Notification Bell & Notifications Page', () => {
  beforeEach(async () => {
    socketHandlers.clear();
    window.localStorage.clear();
    document.cookie = 'cc_csrf=tok; path=/';
    await setAppLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows unread badge on bell, lists alerts, and marks single and all read', async () => {
    let unread = 1;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: USER }), { status: 200 }),
          );
        }
        if (url.endsWith('/notifications/n1/read') && init?.method === 'PATCH') {
          unread = 0;
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                notification: { ...SAMPLE_NOTIF, readAt: new Date().toISOString() },
              }),
              { status: 200 },
            ),
          );
        }
        if (url.endsWith('/notifications/read-all') && init?.method === 'POST') {
          unread = 0;
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, updatedCount: 1 }), { status: 200 }),
          );
        }
        if (url.includes('/notifications')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                items:
                  unread > 0
                    ? [SAMPLE_NOTIF]
                    : [{ ...SAMPLE_NOTIF, readAt: new Date().toISOString() }],
                unreadCount: unread,
                page: 1,
                limit: 30,
                total: 1,
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/issues/CC-2026-000011')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                issue: {
                  id: 'iss1',
                  publicId: 'CC-2026-000011',
                  title: 'Test',
                  description: 'Test',
                  category: 'ROADS_POTHOLES',
                  severity: 'MEDIUM',
                  status: 'RESOLVED',
                  location: { type: 'Point', coordinates: [77.59, 12.97] },
                  address: {
                    state: null,
                    district: null,
                    city: null,
                    locality: null,
                    pincode: null,
                  },
                  images: [],
                  resolutionImages: [],
                  routingStatus: 'NO_AUTHORITY_ONBOARDED',
                  authority: null,
                  departmentName: null,
                  reporter: { displayName: 'Asha', isAnonymous: false },
                  affectedCount: 1,
                  priorityScore: 50,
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
                  resolvedAt: null,
                  closedAt: null,
                  reopenCount: 0,
                  canConfirm: false,
                  canReopen: false,
                  allowedTransitions: [],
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
        <MemoryRouter initialEntries={['/notifications']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText('Status Updated (RESOLVED): CC-2026-000011', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('unread-badge')).toHaveTextContent('1');

    // Simulate live Socket.IO event & toast dismiss/tolerance
    act(() => {
      socketHandlers.get('connect_error')?.(new Error('offline'));
      socketHandlers.get('notification')?.({
        ...SAMPLE_NOTIF,
        id: 'n-live',
        title: 'Live Alert: CC-2026-000011',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Live Alert: CC-2026-000011');
    fireEvent.click(screen.getByRole('button', { name: /^dismiss$/i }));
    await waitFor(() => {
      expect(screen.queryByText('Live Alert: CC-2026-000011')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^mark read$/i }));
    await waitFor(() => {
      expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /unread only/i }));
    expect(screen.getByRole('button', { name: /unread only/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }, 15_000);

  it('marks all notifications read and clears live toast when following issue link', async () => {
    let unread = 1;
    let markAllCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/auth/me')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, user: USER }), { status: 200 }),
          );
        }
        if (url.endsWith('/notifications/read-all') && init?.method === 'POST') {
          markAllCalls += 1;
          unread = 0;
          return Promise.resolve(
            new Response(JSON.stringify({ ok: true, updatedCount: 1 }), { status: 200 }),
          );
        }
        if (url.includes('/notifications')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                items:
                  unread > 0
                    ? [SAMPLE_NOTIF]
                    : [{ ...SAMPLE_NOTIF, readAt: new Date().toISOString() }],
                unreadCount: unread,
                page: 1,
                limit: 30,
                total: 1,
              }),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/issues/CC-2026-000011')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                issue: {
                  id: 'iss1',
                  publicId: 'CC-2026-000011',
                  title: 'Test',
                  description: 'Test',
                  category: 'ROADS_POTHOLES',
                  severity: 'MEDIUM',
                  status: 'RESOLVED',
                  location: { type: 'Point', coordinates: [77.59, 12.97] },
                  address: {
                    state: null,
                    district: null,
                    city: null,
                    locality: null,
                    pincode: null,
                  },
                  images: [],
                  resolutionImages: [],
                  routingStatus: 'NO_AUTHORITY_ONBOARDED',
                  authority: null,
                  departmentName: null,
                  reporter: { displayName: 'Asha', isAnonymous: false },
                  affectedCount: 1,
                  priorityScore: 50,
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
                  resolvedAt: null,
                  closedAt: null,
                  reopenCount: 0,
                  canConfirm: false,
                  canReopen: false,
                  allowedTransitions: [],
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
        <MemoryRouter initialEntries={['/notifications']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(
      await screen.findByText('Status Updated (RESOLVED): CC-2026-000011', {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /mark all read/i }));
    await waitFor(() => {
      expect(markAllCalls).toBe(1);
      expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument();
    });

    act(() => {
      socketHandlers.get('notification')?.({
        ...SAMPLE_NOTIF,
        id: 'n-live-link',
        title: 'Live Link Alert',
      });
    });
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Live Link Alert');
    const toastLink = toast.querySelector('a');
    expect(toastLink).not.toBeNull();
    fireEvent.click(toastLink as HTMLElement);
    await waitFor(() => {
      expect(screen.queryByText('Live Link Alert')).not.toBeInTheDocument();
    });
  }, 15_000);
});
