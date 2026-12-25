import { MapPin, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { PublicIssueSummary } from '@civicconnect/shared';
import { IssueStatusBadge } from './IssueStatusBadge';

export function IssueCard({ issue }: { issue: PublicIssueSummary }) {
  const { t } = useTranslation();
  const thumb = issue.images[0];
  const locationParts = [issue.address.locality, issue.address.city, issue.address.state].filter(
    Boolean,
  );

  return (
    <article className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-teal-600 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-teal-500">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold text-teal-800 dark:text-teal-300">
            {issue.publicId}
          </span>
          <IssueStatusBadge status={issue.status} />
        </div>

        {thumb && (
          <img
            src={thumb.thumbUrl}
            alt={issue.title}
            loading="lazy"
            className="h-40 w-full rounded-xl object-cover bg-slate-100 dark:bg-slate-800"
          />
        )}

        <div>
          <Link
            to={`/issues/${issue.publicId}`}
            className="text-base font-semibold text-slate-900 hover:text-teal-700 hover:underline dark:text-slate-100 dark:hover:text-teal-300"
          >
            {issue.title}
          </Link>
          <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">
            {issue.description}
          </p>
        </div>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
            {t(`categories.${issue.category}`)}
          </span>
          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
            {t(`severities.${issue.severity}`)}
          </span>
        </div>

        {issue.communityVerified && (
          <p className="font-semibold text-teal-700 dark:text-teal-300">
            {t('community.verified')}
          </p>
        )}
        {locationParts.length > 0 && (
          <p className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{locationParts.join(', ')}</span>
          </p>
        )}

        <p className="flex items-center gap-1.5">
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400"
            aria-hidden="true"
          />
          <span>
            {issue.authority
              ? `${t('issues.onboardedPrefix')}: ${issue.authority.name}`
              : t('issues.noAuthorityPublic')}
          </span>
        </p>

        <div className="flex items-center justify-between pt-1">
          <span>
            {t('issues.reportedByLabel')}: {issue.reporter.displayName}
          </span>
          <span>{new Date(issue.createdAt).toLocaleDateString()}</span>
        </div>
      </div>
    </article>
  );
}
