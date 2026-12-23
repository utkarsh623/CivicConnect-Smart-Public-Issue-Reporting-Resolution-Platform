import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Download, Flame, Settings } from 'lucide-react';
import { lazy, Suspense, useState, type FormEvent } from 'react';
import { AuthorityManagement } from '../components/AuthorityManagement';
import { useTranslation } from 'react-i18next';
import type { PublicUser, ScoringConfig } from '@civicconnect/shared';
import {
  downloadAnalyticsCsv,
  fetchAnalyticsOverview,
  fetchScoringConfig,
  updateScoringConfig,
} from '../api/analyticsApi';

const AnalyticsCharts = lazy(() =>
  import('../components/AnalyticsCharts').then((m) => ({ default: m.AnalyticsCharts })),
);

export function AdminDashboardPage({ user }: { user: PublicUser | null | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [days, setDays] = useState(90);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configSaved, setConfigSaved] = useState(false);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const overviewQuery = useQuery({
    queryKey: ['analytics', 'overview', days],
    queryFn: () => fetchAnalyticsOverview({ days }),
  });

  const configQuery = useQuery({
    queryKey: ['admin', 'config', 'scoring'],
    queryFn: fetchScoringConfig,
    enabled: isSuperAdmin,
  });

  const [weightOverrides, setWeightOverrides] = useState<{
    severity?: string;
    impact?: string;
    affected?: string;
    time?: string;
    dupRadius?: string;
  }>({});

  const weightSeverity =
    weightOverrides.severity ?? String(configQuery.data?.weights.severity ?? '0.4');
  const weightImpact = weightOverrides.impact ?? String(configQuery.data?.weights.impact ?? '0.3');
  const weightAffected =
    weightOverrides.affected ?? String(configQuery.data?.weights.affected ?? '0.2');
  const weightTime = weightOverrides.time ?? String(configQuery.data?.weights.time ?? '0.1');
  const dupRadius =
    weightOverrides.dupRadius ?? String(configQuery.data?.duplicate.defaultRadiusM ?? '30');

  const saveConfigMutation = useMutation({
    mutationFn: (next: ScoringConfig) => updateScoringConfig(next),
    onSuccess: async () => {
      setConfigError(null);
      setConfigSaved(true);
      setWeightOverrides({});
      await queryClient.invalidateQueries({ queryKey: ['admin', 'config', 'scoring'] });
    },
    onError: (err) => {
      setConfigSaved(false);
      setConfigError(err instanceof Error ? err.message : 'Could not update config');
    },
  });

  const handleExportCsv = async () => {
    setCsvNotice(null);
    try {
      const csvText = await downloadAnalyticsCsv({ days });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `civicconnect-analytics-${days}d.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setCsvNotice(t('analytics.csvReady'));
    } catch (err) {
      setCsvNotice(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleConfigSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!configQuery.data) return;
    setConfigError(null);
    setConfigSaved(false);
    const next: ScoringConfig = {
      ...configQuery.data,
      weights: {
        severity: Number(weightSeverity),
        impact: Number(weightImpact),
        affected: Number(weightAffected),
        time: Number(weightTime),
      },
      duplicate: {
        ...configQuery.data.duplicate,
        defaultRadiusM: Number(dupRadius),
      },
    };
    const sum =
      next.weights.severity + next.weights.impact + next.weights.affected + next.weights.time;
    if (Math.abs(sum - 1) >= 0.001) {
      setConfigError(t('analytics.weightsSumError'));
      return;
    }
    saveConfigMutation.mutate(next);
  };

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <BarChart3 className="h-6 w-6 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold">{t('analytics.title')}</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {t('analytics.subtitle')}
              {overview ? ` · ${overview.scope.level}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="analytics-days" className="sr-only">
            {t('analytics.windowLabel')}
          </label>
          <select
            id="analytics-days"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
          >
            <option value={30}>{t('analytics.days30')}</option>
            <option value={90}>{t('analytics.days90')}</option>
            <option value={365}>{t('analytics.days365')}</option>
          </select>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{t('analytics.exportCsv')}</span>
          </button>
        </div>
      </section>
      {user && (isSuperAdmin || user.role === 'STATE_ADMIN') && (
        <AuthorityManagement key={user.id} user={user} />
      )}

      {csvNotice && (
        <p role="status" className="text-xs font-medium text-teal-800 dark:text-teal-300">
          {csvNotice}
        </p>
      )}

      {overviewQuery.isPending && (
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {overviewQuery.isError && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
          {t('analytics.loadError')}
        </p>
      )}

      {overview && (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label={t('analytics.kpiTotal')} value={String(overview.kpis.total)} />
            <KpiCard label={t('analytics.kpiOpen')} value={String(overview.kpis.open)} />
            <KpiCard
              label={t('analytics.kpiResolutionRate')}
              value={`${overview.kpis.resolutionRatePct}%`}
            />
            <KpiCard label={t('analytics.kpiSlaAtRisk')} value={String(overview.kpis.slaAtRisk)} />
            <KpiCard
              label={t('analytics.kpiSlaOverdue')}
              value={`${overview.kpis.slaOverdue} (${overview.kpis.slaBreachRatePct}%)`}
            />
            <KpiCard
              label={t('analytics.kpiAvgResolve')}
              value={
                overview.kpis.avgTimeToResolveHours !== null
                  ? `${overview.kpis.avgTimeToResolveHours}h`
                  : '—'
              }
            />
          </section>

          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                {t('issues.loadingList')}
              </div>
            }
          >
            <AnalyticsCharts data={overview} />
          </Suspense>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-2">
                <Flame className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <h2 className="text-base font-semibold">{t('analytics.hotspotsTitle')}</h2>
              </div>
              {overview.hotspots.length === 0 ? (
                <p className="text-xs text-slate-500">{t('analytics.noData')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2 pr-3">{t('analytics.areaCol')}</th>
                        <th className="py-2 pr-3">{t('issues.categoryLabel')}</th>
                        <th className="py-2 pr-3">{t('analytics.countCol')}</th>
                        <th className="py-2">{t('analytics.avgPriorityCol')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.hotspots.map((spot) => (
                        <tr
                          key={spot.id}
                          className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                        >
                          <td className="py-2 pr-3 font-medium">
                            {[spot.city, spot.district, spot.state].filter(Boolean).join(', ') ||
                              `${spot.center[1].toFixed(2)}, ${spot.center[0].toFixed(2)}`}
                          </td>
                          <td className="py-2 pr-3">{t(`categories.${spot.dominantCategory}`)}</td>
                          <td className="py-2 pr-3 font-semibold">{spot.count}</td>
                          <td className="py-2">{spot.avgPriority}/100</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-base font-semibold">{t('analytics.byAuthorityTitle')}</h2>
              {overview.byAuthority.length === 0 ? (
                <p className="text-xs text-slate-500">{t('analytics.noData')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2 pr-3">{t('analytics.authorityCol')}</th>
                        <th className="py-2 pr-3">{t('analytics.countCol')}</th>
                        <th className="py-2 pr-3">{t('analytics.kpiResolutionRate')}</th>
                        <th className="py-2">{t('analytics.kpiSlaOverdue')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.byAuthority.map((row) => (
                        <tr
                          key={row.authorityId}
                          className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                        >
                          <td className="py-2 pr-3 font-medium">{row.name}</td>
                          <td className="py-2 pr-3">{row.count}</td>
                          <td className="py-2 pr-3">{row.resolutionRatePct}%</td>
                          <td className="py-2 font-semibold text-rose-700 dark:text-rose-300">
                            {row.overdue}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {isSuperAdmin && configQuery.data && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2">
            <Settings className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <h2 className="text-base font-semibold">{t('analytics.configTitle')}</h2>
          </div>
          <form onSubmit={handleConfigSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label htmlFor="w-sev" className="block font-medium">
                  {t('analytics.weightSeverity')}
                </label>
                <input
                  id="w-sev"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={weightSeverity}
                  onChange={(e) =>
                    setWeightOverrides((prev) => ({ ...prev, severity: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="w-imp" className="block font-medium">
                  {t('analytics.weightImpact')}
                </label>
                <input
                  id="w-imp"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={weightImpact}
                  onChange={(e) =>
                    setWeightOverrides((prev) => ({ ...prev, impact: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="w-aff" className="block font-medium">
                  {t('analytics.weightAffected')}
                </label>
                <input
                  id="w-aff"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={weightAffected}
                  onChange={(e) =>
                    setWeightOverrides((prev) => ({ ...prev, affected: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="w-time" className="block font-medium">
                  {t('analytics.weightTime')}
                </label>
                <input
                  id="w-time"
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={weightTime}
                  onChange={(e) =>
                    setWeightOverrides((prev) => ({ ...prev, time: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="dup-radius" className="block font-medium">
                  {t('analytics.dupRadiusLabel')}
                </label>
                <input
                  id="dup-radius"
                  type="number"
                  min="5"
                  max="500"
                  value={dupRadius}
                  onChange={(e) =>
                    setWeightOverrides((prev) => ({ ...prev, dupRadius: e.target.value }))
                  }
                  className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            {configError && (
              <p role="alert" className="text-rose-700 dark:text-rose-300">
                {configError}
              </p>
            )}
            {configSaved && (
              <p role="status" className="text-emerald-700 dark:text-emerald-300">
                {t('analytics.configSaved')}
              </p>
            )}
            <button
              type="submit"
              disabled={saveConfigMutation.isPending}
              className="min-h-10 rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {t('analytics.saveConfigBtn')}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

function KpiCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">{value}</p>
    </div>
  );
}
