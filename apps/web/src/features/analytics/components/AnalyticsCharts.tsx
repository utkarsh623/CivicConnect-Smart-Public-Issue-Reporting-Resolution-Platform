import { useTranslation } from 'react-i18next';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsOverviewResponse } from '@civicconnect/shared';

export function AnalyticsCharts({ data }: { data: AnalyticsOverviewResponse }) {
  const { t } = useTranslation();

  const categoryRows = data.byCategory.map((c) => ({
    name: t(`categories.${c.category}`),
    reported: c.count,
    resolved: c.resolved,
  }));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-base font-semibold">{t('analytics.monthlyTrendTitle')}</h2>
        {data.monthlyTrend.length === 0 ? (
          <p className="text-xs text-slate-500">{t('analytics.noData')}</p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={240}>
              <LineChart data={data.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="reported"
                  stroke="#0f766e"
                  name={t('analytics.reportedSeries')}
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="resolved"
                  stroke="#10b981"
                  name={t('analytics.resolvedSeries')}
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-base font-semibold">{t('analytics.byCategoryTitle')}</h2>
        {categoryRows.length === 0 ? (
          <p className="text-xs text-slate-500">{t('analytics.noData')}</p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={240}>
              <BarChart data={categoryRows}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="reported" fill="#0f766e" name={t('analytics.reportedSeries')} />
                <Bar dataKey="resolved" fill="#10b981" name={t('analytics.resolvedSeries')} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
