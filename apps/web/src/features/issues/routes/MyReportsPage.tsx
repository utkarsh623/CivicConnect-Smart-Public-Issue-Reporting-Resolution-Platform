import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { fetchMyIssues } from '../api/issuesApi';
import { IssueCard } from '../components/IssueCard';
import { isReportQueueChange, loadQueuedReports } from '../lib/offlineDraftQueue';

export function MyReportsPage({ userId }: { userId: string | undefined }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [queuedCount, setQueuedCount] = useState(() => loadQueuedReports(userId).length);
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (isReportQueueChange(event.key, userId)) setQueuedCount(loadQueuedReports(userId).length);
    };
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [userId]);

  const myQuery = useQuery({
    queryKey: ['me', 'issues', userId, page],
    queryFn: () => fetchMyIssues(page, 12),
  });

  const totalPages = Math.max(1, Math.ceil((myQuery.data?.total ?? 0) / 12));

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-2xl font-bold">{t('pages.myReportsTitle')}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t('pages.myReportsSubtitle')}
          </p>
        </div>
        <Link
          to="/report"
          className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          {t('home.ctaReport')}
        </Link>
      </section>

      {queuedCount > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/50">
          <p className="font-semibold">
            {t('issues.queuedTitle')}: {queuedCount}{' '}
            <Link to="/report" className="underline">
              {t('issues.syncQueued')}
            </Link>
          </p>
        </section>
      )}

      {myQuery.isError && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
          {t('issues.loadFailed')}{' '}
          <button type="button" className="underline" onClick={() => void myQuery.refetch()}>
            {t('system.retry')}
          </button>
        </p>
      )}
      {myQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {myQuery.data && myQuery.data.items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {t('issues.emptyList')}
        </div>
      )}

      {myQuery.data && myQuery.data.items.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {myQuery.data.items.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50 dark:border-slate-700"
              >
                {t('issues.prevPage')}
              </button>
              <span>{t('issues.pageOf', { page, totalPages })}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50 dark:border-slate-700"
              >
                {t('issues.nextPage')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
