import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  type IssueCategory,
  type IssueSeverity,
  type IssueStatus,
  type ListIssuesQuery,
} from '@civicconnect/shared';
import { fetchPublicIssues } from '../api/issuesApi';
import { IssueCard } from '../components/IssueCard';

export function IssuesListPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const q = searchParams.get('q') ?? '';
  const city = searchParams.get('city') ?? '';
  const category = searchParams.get('category') ?? '';
  const status = searchParams.get('status') ?? '';
  const severity = searchParams.get('severity') ?? '';
  const sort = (searchParams.get('sort') as ListIssuesQuery['sort'] | null) ?? 'newest';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const limit = 12;

  const queryParams: Partial<ListIssuesQuery> = {
    ...(q ? { q } : {}),
    ...(city ? { city } : {}),
    ...(category ? { category: category as IssueCategory } : {}),
    ...(status ? { status: status as IssueStatus } : {}),
    ...(severity ? { severity: severity as IssueSeverity } : {}),
    sort,
    page,
    limit,
  };

  const issuesQuery = useQuery({
    queryKey: ['issues', 'public', queryParams],
    queryFn: () => fetchPublicIssues(queryParams),
    placeholderData: (prev) => prev,
  });

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    if (key !== 'page') {
      next.delete('page');
    }
    setSearchParams(next, { replace: key === 'q' });
  };

  const total = issuesQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-2xl font-bold">{t('pages.publicIssuesTitle')}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {t('pages.publicIssuesSubtitle')}
          </p>
        </div>
        <Link
          to="/report"
          className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
        >
          {t('home.ctaReport')}
        </Link>
      </section>

      <section
        aria-label="Filter public issues"
        className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="lg:col-span-2">
          <label htmlFor="filter-q" className="block text-xs font-medium">
            {t('issues.searchLabel')}
          </label>
          <div className="relative mt-1">
            <Search
              className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="filter-q"
              type="search"
              maxLength={100}
              placeholder={t('issues.searchPlaceholder')}
              value={q}
              onChange={(e) => updateFilter('q', e.target.value)}
              className="min-h-10 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-9 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div>
          <label htmlFor="filter-category" className="block text-xs font-medium">
            {t('issues.categoryLabel')}
          </label>
          <select
            id="filter-category"
            value={category}
            onChange={(e) => updateFilter('category', e.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allCategories')}</option>
            {ISSUE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {t(`categories.${cat}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-status" className="block text-xs font-medium">
            {t('issues.statusLabel')}
          </label>
          <select
            id="filter-status"
            value={status}
            onChange={(e) => updateFilter('status', e.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allStatuses')}</option>
            {ISSUE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {t(`statuses.${st}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-severity" className="block text-xs font-medium">
            {t('issues.severityLabel')}
          </label>
          <select
            id="filter-severity"
            value={severity}
            onChange={(e) => updateFilter('severity', e.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{t('issues.allSeverities')}</option>
            {ISSUE_SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {t(`severities.${sev}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-sort" className="block text-xs font-medium">
            {t('issues.sortLabel')}
          </label>
          <select
            id="filter-sort"
            value={sort}
            onChange={(e) => updateFilter('sort', e.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="newest">{t('issues.sortNewest')}</option>
            <option value="priority">{t('issues.sortPriority')}</option>
            <option value="upvotes">{t('issues.sortUpvotes')}</option>
          </select>
        </div>
      </section>

      {issuesQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {issuesQuery.isError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <span>{t('issues.loadFailed')} </span>
          <button
            type="button"
            onClick={() => void issuesQuery.refetch()}
            className="font-semibold underline"
          >
            {t('system.retry')}
          </button>
        </div>
      )}

      {issuesQuery.data && issuesQuery.data.items.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          {t('issues.emptyList')}
        </div>
      )}

      {issuesQuery.data && issuesQuery.data.items.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {issuesQuery.data.items.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => updateFilter('page', String(page - 1))}
              className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50 dark:border-slate-700"
            >
              {t('issues.prevPage')}
            </button>
            <span>{t('issues.pageOf', { page, totalPages })}</span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => updateFilter('page', String(page + 1))}
              className="min-h-9 rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50 dark:border-slate-700"
            >
              {t('issues.nextPage')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
