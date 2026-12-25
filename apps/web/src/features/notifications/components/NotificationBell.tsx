import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import { REALTIME_PATH, type PublicNotification, type PublicUser } from '@civicconnect/shared';
import { fetchNotifications } from '../api/notificationsApi';
import { getSocketOrigin } from '../../../lib/apiClient';

export function NotificationBell({ user }: { user: PublicUser | null | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [liveToast, setLiveToast] = useState<PublicNotification | null>(null);

  const countQuery = useQuery({
    queryKey: ['notifications', 'unread-count', user?.id],
    queryFn: () => fetchNotifications({ unreadOnly: true, page: 1, limit: 1 }),
    enabled: Boolean(user),
    retry: false,
    refetchInterval: user ? 60_000 : false,
  });

  useEffect(() => {
    if (!user || typeof window === 'undefined') return;

    const socketOrigin = getSocketOrigin();
    const socketOptions = {
      path: REALTIME_PATH,
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 3,
    };
    const socket = socketOrigin ? io(socketOrigin, socketOptions) : io(socketOptions);

    socket.on('notification', (payload: PublicNotification) => {
      setLiveToast(payload);
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['issues'] });
    });

    socket.on('connect_error', () => {
      // Silently tolerate offline/WS-disabled dev modes; REST polling remains available
    });

    return () => {
      socket.disconnect();
    };
  }, [user, queryClient]);

  if (!user) return null;

  const unread = countQuery.data?.unreadCount ?? 0;

  return (
    <div className="relative">
      <Link
        to="/notifications"
        aria-label={t('notifications.bellLabel', { count: unread })}
        className="relative inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unread > 0 && (
          <span
            data-testid="unread-badge"
            className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Link>

      {liveToast && (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-50 max-w-xs rounded-xl border border-teal-300 bg-white p-3 text-xs shadow-lg dark:border-teal-700 dark:bg-slate-900"
        >
          <p className="font-semibold text-teal-800 dark:text-teal-300">{liveToast.title}</p>
          <p className="mt-1 text-slate-700 dark:text-slate-300">{liveToast.body}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            {liveToast.issuePublicId && (
              <Link
                to={`/issues/${liveToast.issuePublicId}`}
                onClick={() => setLiveToast(null)}
                className="font-semibold text-teal-700 underline"
              >
                {t('issues.viewIssueBtn')}
              </Link>
            )}
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="text-slate-500 underline"
            >
              {t('notifications.dismiss')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
