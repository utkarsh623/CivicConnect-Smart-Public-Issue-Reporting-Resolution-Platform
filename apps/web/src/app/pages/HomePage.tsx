import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Map, MapPinPlus, Search } from 'lucide-react';
import { fetchPublicIssues } from '../../features/issues/api/issuesApi';
import { IssueCard } from '../../features/issues/components/IssueCard';

export function HomePage() {
  const { t } = useTranslation();

  const navigate = useNavigate();
  const recent = useQuery({
    queryKey: ['issues', 'recent'],
    queryFn: () => fetchPublicIssues({ sort: 'newest', limit: 3 }),
  });

  const steps = [
    t('home.steps.one'),
    t('home.steps.two'),
    t('home.steps.three'),
    t('home.steps.four'),
  ];

  return (
    <div className="space-y-8">
      <section className="grid grid-cols-1 items-center gap-6 rounded-2xl bg-teal-950 p-4 text-white min-[380px]:p-6 sm:p-9 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div>
          <h1 className="max-w-xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {t('home.heroTitle')}
          </h1>
          <p className="mt-3 max-w-xl leading-relaxed text-teal-50">{t('home.heroSubtitle')}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/report"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-300 px-4 py-2.5 text-sm font-semibold text-teal-950 hover:bg-teal-200 focus-visible:outline-white"
            >
              <MapPinPlus className="size-5" aria-hidden="true" />
              {t('home.ctaReport')}
            </Link>
            <Link
              to="/explore"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-teal-400/60 px-4 py-2.5 text-sm font-semibold hover:bg-teal-900 focus-visible:outline-white"
            >
              <Map className="size-5" aria-hidden="true" />
              {t('home.ctaExplore')}
            </Link>
          </div>
        </div>
        <form
          role="search"
          className="min-w-0 rounded-xl border border-teal-700 bg-teal-900/60 p-3 min-[380px]:p-5"
          onSubmit={(event) => {
            event.preventDefault();
            const query = new FormData(event.currentTarget).get('q');
            if (typeof query !== 'string' || !query.trim()) return;
            const value = query.trim();
            void navigate(
              /^CC-\d{4}-\d{6,}$/i.test(value)
                ? `/issues/${value.toUpperCase()}`
                : `/issues?${new URLSearchParams({ q: value }).toString()}`,
            );
          }}
        >
          <label htmlFor="report-search" className="block text-lg font-semibold">
            {t('home.find')}
          </label>
          <p className="mt-1 text-sm text-teal-100" id="search-hint">
            {t('home.hint')}
          </p>
          <div className="mt-4 flex items-center gap-1 rounded-xl bg-white p-1 focus-within:ring-2 focus-within:ring-teal-300">
            <input
              className="min-w-0 flex-1 bg-transparent px-2 text-base text-slate-900 outline-none placeholder:text-slate-500"
              type="search"
              id="report-search"
              name="q"
              required
              maxLength={100}
              aria-describedby="search-hint"
              placeholder="CC-2026-000042"
            />
            <button
              type="submit"
              aria-label={t('home.search')}
              className="grid size-11 shrink-0 place-items-center rounded-lg bg-teal-700 text-white hover:bg-teal-800"
            >
              <Search className="size-5" aria-hidden="true" />
            </button>
          </div>
        </form>
      </section>
      <section aria-labelledby="recent-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 id="recent-heading" className="text-xl font-bold">
            {t('home.recent')}
          </h2>
          <Link
            to="/issues"
            className="inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:underline dark:text-teal-300"
          >
            {t('home.viewAll')}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
        {recent.isPending && <p role="status">{t('issues.loadingList')}</p>}
        {recent.isError && (
          <p role="alert" className="text-sm">
            {t('issues.loadFailed')}{' '}
            <button
              type="button"
              onClick={() => void recent.refetch()}
              className="font-semibold underline"
            >
              {t('system.retry')}
            </button>
          </p>
        )}
        {recent.data?.items?.length === 0 && (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm dark:border-slate-700">
            {t('home.empty')}
          </p>
        )}
        {recent.data?.items?.length ? (
          <div className="grid gap-4 md:grid-cols-3">
            {recent.data.items.map((issue) => (
              <IssueCard key={issue.id} issue={issue} />
            ))}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="workflow-heading">
        <h2 id="workflow-heading" className="text-lg font-semibold">
          {t('home.workflowTitle')}
        </h2>
        <ol className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((label) => (
            <li
              key={label}
              className="rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              {label}
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{t('home.scopeNote')}</p>
      </section>
    </div>
  );
}
