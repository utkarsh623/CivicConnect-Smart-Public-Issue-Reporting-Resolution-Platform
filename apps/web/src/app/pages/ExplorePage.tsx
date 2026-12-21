import { useTranslation } from 'react-i18next';
import { JurisdictionExplorerPage } from '../../features/geo/routes/JurisdictionExplorerPage';
import { IssuesMapExplorer } from '../../features/issues/components/IssuesMapExplorer';

export function ExplorePage() {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-2xl font-bold">{t('pages.exploreTitle')}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {t('pages.exploreSubtitle')}
        </p>
      </section>

      <IssuesMapExplorer />

      <JurisdictionExplorerPage embedded />
    </div>
  );
}
