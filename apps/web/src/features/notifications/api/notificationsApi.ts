import type { NotificationsListResponse, PublicNotification } from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

export async function fetchNotifications(
  options: {
    unreadOnly?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<NotificationsListResponse> {
  const search = new URLSearchParams();
  if (options.unreadOnly) search.set('unreadOnly', 'true');
  if (options.page) search.set('page', String(options.page));
  if (options.limit) search.set('limit', String(options.limit));
  const qs = search.toString();
  const { data } = await apiFetch<NotificationsListResponse>(`/notifications${qs ? `?${qs}` : ''}`);
  return data;
}

export async function markNotificationRead(id: string): Promise<PublicNotification> {
  const { data } = await apiFetch<{ ok: true; notification: PublicNotification }>(
    `/notifications/${encodeURIComponent(id)}/read`,
    { method: 'PATCH' },
  );
  return data.notification;
}

export async function markAllNotificationsRead(): Promise<number> {
  const { data } = await apiFetch<{ ok: true; updatedCount: number }>('/notifications/read-all', {
    method: 'POST',
  });
  return data.updatedCount;
}
