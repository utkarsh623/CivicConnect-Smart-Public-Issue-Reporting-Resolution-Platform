import { Activity, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSystemStatus } from '../hooks/useSystemStatus';

export function SystemStatusPanel() {
  const { t } = useTranslation();
  const { metaQuery, readyQuery } = useSystemStatus();

  const isLoading = metaQuery.isLoading || readyQuery.isLoading;
  const hasError = metaQuery.isError || readyQuery.isError;

  const refetchAll = () => {
    void metaQuery.refetch();
    void readyQuery.refetch();
  };

  return (
    <section
      aria-labelledby="system-status-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <h2 id="system-status-heading" className="text-base font-semibold">
            {t('system.title')}
          </h2>
        </div>

        <button
          type="button"
          onClick={refetchAll}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('system.retry')}</span>
        </button>
      </div>

      {isLoading && (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{t('system.loading')}</p>
      )}

      {!isLoading && hasError && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">
          {t('system.error')}
        </p>
      )}

      {!isLoading && !hasError && metaQuery.data && readyQuery.data && (
        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{t('system.apiStatus')}</dt>
            <dd className="mt-1 font-medium">
              {readyQuery.data.ok ? t('system.ready') : t('system.degraded')}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <dt className="text-xs text-slate-500 dark:text-slate-400">
              {t('system.environment')}
            </dt>
            <dd className="mt-1 font-medium">{metaQuery.data.environment}</dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{t('system.mongo')}</dt>
            <dd className="mt-1 font-medium">
              {readyQuery.data.checks.mongo === 'up' ? t('system.up') : t('system.down')}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <dt className="text-xs text-slate-500 dark:text-slate-400">{t('system.redis')}</dt>
            <dd className="mt-1 font-medium">
              {readyQuery.data.checks.redis === 'up' ? t('system.up') : t('system.down')}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
