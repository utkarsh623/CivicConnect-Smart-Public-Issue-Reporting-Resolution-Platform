import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SystemStatusPanel } from '../../features/system/components/SystemStatusPanel';

export function HomePage() {
  const { t } = useTranslation();

  const steps = [
    t('home.steps.one'),
    t('home.steps.two'),
    t('home.steps.three'),
    t('home.steps.four'),
  ];

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{t('home.heroTitle')}</h1>
        <p className="mt-3 max-w-2xl text-base text-slate-600 dark:text-slate-300">
          {t('home.heroSubtitle')}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/report"
            className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
          >
            {t('home.ctaReport')}
          </Link>
          <Link
            to="/explore"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {t('home.ctaExplore')}
          </Link>
        </div>

        <p className="mt-5 text-xs text-slate-600 dark:text-slate-400">{t('home.scopeNote')}</p>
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
      </section>

      <SystemStatusPanel />
    </div>
  );
}
