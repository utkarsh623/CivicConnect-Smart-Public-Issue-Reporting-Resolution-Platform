import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export function ExplorePlaceholderPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('pages.exploreTitle')}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {t('pages.exploreSubtitle')}
      </p>
    </section>
  );
}

export function ReportPlaceholderPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('pages.reportTitle')}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('pages.reportSubtitle')}</p>
      <p
        role="alert"
        className="mt-4 rounded-lg bg-amber-100 px-4 py-3 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
      >
        {t('banners.emergency')}
      </p>
    </section>
  );
}

export function AboutPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('pages.aboutTitle')}</h1>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t('pages.aboutBody')}</p>
    </section>
  );
}

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('pages.notFoundTitle')}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('pages.notFoundBody')}</p>
      <Link
        to="/"
        className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
      >
        {t('pages.backHome')}
      </Link>
    </section>
  );
}
