import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { AbuseReportStatus, ModerationDecisionAction } from '@civicconnect/shared';
import { fetchModerationQueue, submitModerationDecision } from '../api/moderationApi';

export function ModerationQueuePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<AbuseReportStatus | ''>('PENDING');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const queueQuery = useQuery({
    queryKey: ['moderation', 'queue', statusFilter],
    queryFn: () =>
      fetchModerationQueue({
        ...(statusFilter ? { status: statusFilter } : {}),
        page: 1,
        limit: 30,
      }),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ModerationDecisionAction }) =>
      submitModerationDecision(id, {
        action,
        ...(noteById[id]?.trim() ? { note: noteById[id].trim() } : {}),
      }),
    onSuccess: async (_data, vars) => {
      setFeedback(t('moderation.decisionSaved', { action: vars.action }));
      await queryClient.invalidateQueries({ queryKey: ['moderation'] });
    },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <ShieldAlert className="h-6 w-6 text-amber-600" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold">{t('moderation.title')}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('moderation.subtitle')}</p>
          </div>
        </div>

        <div>
          <label htmlFor="mod-status-filter" className="sr-only">
            {t('moderation.filterLabel')}
          </label>
          <select
            id="mod-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AbuseReportStatus | '')}
            className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('moderation.allStatuses')}</option>
            <option value="PENDING">PENDING</option>
            <option value="DISMISSED">DISMISSED</option>
            <option value="CONTENT_HIDDEN">CONTENT_HIDDEN</option>
            <option value="CONTENT_RESTORED">CONTENT_RESTORED</option>
            <option value="USER_SUSPENDED">USER_SUSPENDED</option>
          </select>
        </div>
      </section>

      {feedback && (
        <p role="status" className="text-xs font-medium text-teal-800 dark:text-teal-300">
          {feedback}
        </p>
      )}

      {queueQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {queueQuery.data && queueQuery.data.items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {t('moderation.empty')}
        </div>
      )}

      {queueQuery.data && queueQuery.data.items.length > 0 && (
        <ul className="space-y-4">
          {queueQuery.data.items.map((item) => (
            <li
              key={item.id}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                    {item.reason}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-400">
                    {item.targetType} · {item.status}
                  </span>
                </div>
                <span className="text-slate-500">{new Date(item.createdAt).toLocaleString()}</span>
              </div>

              <p className="text-sm font-semibold">{item.targetSummary}</p>
              {item.details && <p className="text-slate-700 dark:text-slate-300">{item.details}</p>}
              {item.issuePublicId && (
                <Link
                  to={`/issues/${item.issuePublicId}`}
                  className="inline-block font-semibold text-teal-700 underline dark:text-teal-400"
                >
                  {item.issuePublicId}
                </Link>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <input
                  type="text"
                  placeholder={t('moderation.notePlaceholder')}
                  value={noteById[item.id] ?? ''}
                  onChange={(e) => setNoteById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  className="min-h-10 min-w-48 flex-1 rounded-lg border border-slate-300 bg-white px-3 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={decideMutation.isPending}
                  onClick={() => decideMutation.mutate({ id: item.id, action: 'DISMISS' })}
                  className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                >
                  {t('moderation.dismissBtn')}
                </button>
                <button
                  type="button"
                  disabled={decideMutation.isPending}
                  onClick={() => decideMutation.mutate({ id: item.id, action: 'HIDE_CONTENT' })}
                  className="min-h-10 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                >
                  {t('moderation.hideBtn')}
                </button>
                <button
                  type="button"
                  disabled={decideMutation.isPending}
                  onClick={() => decideMutation.mutate({ id: item.id, action: 'RESTORE_CONTENT' })}
                  className="min-h-10 rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
                >
                  {t('moderation.restoreBtn')}
                </button>
                <button
                  type="button"
                  disabled={decideMutation.isPending}
                  onClick={() => decideMutation.mutate({ id: item.id, action: 'SUSPEND_USER' })}
                  className="min-h-10 rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800"
                >
                  {t('moderation.suspendBtn')}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
