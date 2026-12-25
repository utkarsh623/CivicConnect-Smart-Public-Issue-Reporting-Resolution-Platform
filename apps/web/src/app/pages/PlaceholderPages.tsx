import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

function LegalDraftNotice() {
  const { t } = useTranslation();
  return (
    <p
      role="note"
      className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
    >
      {t('legal.draftNotice')}
    </p>
  );
}

export function AboutPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('pages.aboutTitle')}</h1>
      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t('pages.aboutBody')}</p>
      <LegalDraftNotice />
      <ul className="mt-4 flex flex-wrap gap-4 text-sm font-medium text-teal-700 underline dark:text-teal-400">
        <li>
          <Link to="/privacy">{t('legal.privacyTitle')}</Link>
        </li>
        <li>
          <Link to="/terms">{t('legal.termsTitle')}</Link>
        </li>
        <li>
          <Link to="/community-guidelines">{t('legal.guidelinesTitle')}</Link>
        </li>
        <li>
          <Link to="/accessibility">{t('legal.accessibilityTitle')}</Link>
        </li>
      </ul>
    </section>
  );
}

export function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('legal.privacyTitle')}</h1>
      <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">{t('legal.privacyBody')}</p>
      <ul className="mt-4 list-disc space-y-3 pl-5 text-sm text-slate-700 dark:text-slate-300">
        <li>{t('legal.publicData')}</li>
        <li>{t('legal.deviceData')}</li>
        <li>{t('legal.voteData')}</li>
        <li>{t('legal.deletionData')}</li>
        <li>{t('legal.services')}</li>
      </ul>
      <LegalDraftNotice />
    </section>
  );
}

export function TermsPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('legal.termsTitle')}</h1>
      <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">{t('legal.termsBody')}</p>
      <LegalDraftNotice />
    </section>
  );
}

export function CommunityGuidelinesPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('legal.guidelinesTitle')}</h1>
      <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">{t('legal.guidelinesBody')}</p>
      <LegalDraftNotice />
    </section>
  );
}

export function AccessibilityPage() {
  const { t } = useTranslation();
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('legal.accessibilityTitle')}</h1>
      <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">
        {t('legal.accessibilityBody')}
      </p>
      <LegalDraftNotice />
    </section>
  );
}

export function ServerErrorPage() {
  const { t } = useTranslation();
  return (
    <section
      role="alert"
      className="rounded-2xl border border-rose-300 bg-rose-50 p-6 text-center dark:border-rose-800 dark:bg-rose-950/30"
    >
      <h1 className="text-2xl font-bold text-rose-900 dark:text-rose-100">
        {t('legal.serverErrorTitle')}
      </h1>
      <p className="mt-2 text-sm text-rose-800 dark:text-rose-200">{t('legal.serverErrorBody')}</p>
      <Link
        to="/"
        className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
      >
        {t('pages.backHome')}
      </Link>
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
