import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notificationsApi';

export function NotificationsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const listQuery = useQuery({
    queryKey: ['notifications', 'list', { unreadOnly }],
    queryFn: () => fetchNotifications({ unreadOnly, page: 1, limit: 30 }),
  });

  const markOneMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <Bell className="h-6 w-6 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold">{t('notifications.title')}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {t('notifications.subtitle', { count: listQuery.data?.unreadCount ?? 0 })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            aria-pressed={unreadOnly}
            className={`min-h-10 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              unreadOnly
                ? 'border-teal-700 bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-200'
                : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700'
            }`}
          >
            {t('notifications.unreadFilter')}
          </button>
          <button
            type="button"
            disabled={(listQuery.data?.unreadCount ?? 0) === 0 || markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            <span>{t('notifications.markAllRead')}</span>
          </button>
        </div>
      </section>

      {listQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {listQuery.data && listQuery.data.items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {t('notifications.empty')}
        </div>
      )}

      {listQuery.data && listQuery.data.items.length > 0 && (
        <ul className="space-y-3">
          {listQuery.data.items.map((item) => {
            const isUnread = item.readAt === null;
            return (
              <li
                key={item.id}
                className={`rounded-2xl border p-4 text-xs ${
                  isUnread
                    ? 'border-teal-300 bg-teal-50/50 dark:border-teal-800 dark:bg-teal-950/30'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                      {item.type}
                    </span>
                    {isUnread && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                        {t('notifications.newBadge')}
                      </span>
                    )}
                  </div>
                  <span className="text-slate-500">
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold">{item.title}</p>
                <p className="mt-1 text-slate-700 dark:text-slate-300">{item.body}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {item.issuePublicId && (
                    <Link
                      to={`/issues/${item.issuePublicId}`}
                      className="font-semibold text-teal-700 underline dark:text-teal-400"
                    >
                      {t('issues.viewIssueBtn')}
                    </Link>
                  )}
                  {isUnread && (
                    <button
                      type="button"
                      disabled={markOneMutation.isPending}
                      onClick={() => markOneMutation.mutate(item.id)}
                      className="font-semibold text-slate-700 underline dark:text-slate-300"
                    >
                      {t('notifications.markRead')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
