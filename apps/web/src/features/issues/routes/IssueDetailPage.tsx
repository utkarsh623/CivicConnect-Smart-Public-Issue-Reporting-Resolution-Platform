import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock, Flag, MapPin, ShieldCheck, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ABUSE_REASON_CODES, type AbuseReasonCode, type PublicUser } from '@civicconnect/shared';
import {
  fetchIssueDetail,
  removeIssueUpvote,
  submitAbuseReport,
  upvoteIssue,
} from '../api/issuesApi';
import { ApiClientError } from '../../../lib/apiClient';
import { IssueCommentsPanel } from '../components/IssueCommentsPanel';
import { IssueStatusBadge } from '../components/IssueStatusBadge';
import { IssueWorkflowPanel } from '../components/IssueWorkflowPanel';
import { CommunityResolutionPanel } from '../components/CommunityResolutionPanel';

export function IssueDetailPage({ user = null }: { user?: PublicUser | null | undefined }) {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['issues', 'detail', id, user?.id],
    queryFn: () => fetchIssueDetail(id ?? ''),
    enabled: Boolean(id),
  });

  const [showFlagForm, setShowFlagForm] = useState(false);
  const [flagReason, setFlagReason] = useState<AbuseReasonCode>('SPAM_OR_SCAM');
  const [flagDetails, setFlagDetails] = useState('');
  const [flagStatus, setFlagStatus] = useState<string | null>(null);

  const flagMutation = useMutation({
    mutationFn: () =>
      submitAbuseReport({
        targetType: 'ISSUE',
        targetId: detailQuery.data?.publicId ?? id ?? '',
        reason: flagReason,
        ...(flagDetails.trim() ? { details: flagDetails.trim() } : {}),
      }),
    onSuccess: () => {
      setShowFlagForm(false);
      setFlagDetails('');
      setFlagStatus(t('moderation.reportSubmitted'));
    },
    onError: (err) => {
      setFlagStatus(err instanceof Error ? err.message : t('moderation.reportError'));
    },
  });

  const upvoteMutation = useMutation({
    mutationFn: (currentlyUpvoted: boolean) =>
      currentlyUpvoted ? removeIssueUpvote(id ?? '') : upvoteIssue(id ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['issues', 'detail', id] });
    },
  });

  if (detailQuery.isPending) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>;
  }

  if (
    detailQuery.isError &&
    !(detailQuery.error instanceof ApiClientError && detailQuery.error.status === 404)
  ) {
    return (
      <div role="alert" className="rounded-xl border border-rose-300 p-4 text-sm">
        {t('issues.loadFailed')}{' '}
        <button
          type="button"
          className="font-semibold underline"
          onClick={() => void detailQuery.refetch()}
        >
          {t('system.retry')}
        </button>
      </div>
    );
  }
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold">{t('pages.notFoundTitle')}</h1>
        <Link
          to="/issues"
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 underline dark:text-teal-400"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t('issues.backToIssues')}</span>
        </Link>
      </section>
    );
  }

  const issue = detailQuery.data;

  return (
    <div className="space-y-6">
      <Link
        to="/issues"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:underline dark:text-teal-400"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>{t('issues.backToIssues')}</span>
      </Link>

      <article className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-sm font-bold text-teal-800 dark:text-teal-300">
            {issue.publicId}
          </span>
          <IssueStatusBadge status={issue.status} />
        </div>

        <h1 className="text-2xl font-bold">{issue.title}</h1>
        <p className="whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">
          {issue.description}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          {user?.isEmailVerified ? (
            <button
              type="button"
              disabled={upvoteMutation.isPending}
              aria-pressed={Boolean(issue.hasUpvoted)}
              onClick={() => upvoteMutation.mutate(Boolean(issue.hasUpvoted))}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                issue.hasUpvoted
                  ? 'border-teal-700 bg-teal-700 text-white dark:bg-teal-600'
                  : 'border-teal-700 text-teal-800 hover:bg-teal-50 dark:border-teal-500 dark:text-teal-300 dark:hover:bg-teal-950/40'
              }`}
            >
              <ThumbsUp className="h-4 w-4" aria-hidden="true" />
              <span>
                {issue.hasUpvoted ? t('smart.upvotedLabel') : t('smart.upvoteBtn')} (
                {issue.affectedCount})
              </span>
            </button>
          ) : (
            <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('smart.affectedCountLabel', { count: issue.affectedCount })}</span>
            </span>
          )}
          {(issue.clusterSize ?? 1) > 1 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t('smart.clusterBadge', { count: issue.clusterSize ?? 1 })}
            </span>
          )}
          {user && (
            <button
              type="button"
              onClick={() => {
                setShowFlagForm((v) => !v);
                setFlagStatus(null);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('moderation.flagIssueBtn')}</span>
            </button>
          )}
        </div>

        {flagStatus && (
          <p role="status" className="text-xs font-medium text-teal-800 dark:text-teal-300">
            {flagStatus}
          </p>
        )}

        {showFlagForm && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/30">
            <label htmlFor="flag-reason" className="block font-semibold">
              {t('moderation.reasonLabel')}
            </label>
            <select
              id="flag-reason"
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value as AbuseReasonCode)}
              className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 dark:border-slate-700 dark:bg-slate-950"
            >
              {ABUSE_REASON_CODES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              maxLength={500}
              placeholder={t('moderation.detailsPlaceholder')}
              value={flagDetails}
              onChange={(e) => setFlagDetails(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={flagMutation.isPending}
              onClick={() => flagMutation.mutate()}
              className="min-h-10 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
            >
              {t('moderation.submitFlagBtn')}
            </button>
          </div>
        )}

        {issue.priorityBreakdown && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 text-xs dark:border-teal-900 dark:bg-teal-950/20">
            <p className="font-semibold text-teal-900 dark:text-teal-200">
              {t('smart.priorityBreakdownTitle')} ({issue.priorityScore}/100)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <span>
                {t('smart.factorSeverity')}: <strong>{issue.priorityBreakdown.severity}</strong>
              </span>
              <span>
                {t('smart.factorImpact')}: <strong>{issue.priorityBreakdown.impact}</strong>
              </span>
              <span>
                {t('smart.factorAffected')}: <strong>{issue.priorityBreakdown.affected}</strong>
              </span>
              <span>
                {t('smart.factorWaiting')}: <strong>{issue.priorityBreakdown.time}</strong>
              </span>
            </div>
          </div>
        )}

        {issue.possibleDuplicates && issue.possibleDuplicates.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/30">
            <p className="font-semibold text-amber-900 dark:text-amber-200">
              {t('smart.possibleDuplicatesTitle')}
            </p>
            <ul className="mt-2 space-y-1">
              {issue.possibleDuplicates.map((dup) => (
                <li key={dup.issueId}>
                  <Link
                    to={`/issues/${dup.publicId}`}
                    className="font-medium text-teal-800 underline dark:text-teal-300"
                  >
                    {dup.publicId}: {dup.title}
                  </Link>{' '}
                  ({dup.distanceM}m, {Math.round(dup.score * 100)}%)
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-950">
          <div className="space-y-1.5">
            <p>
              <strong>{t('issues.categoryLabel')}:</strong> {t(`categories.${issue.category}`)}
            </p>
            <p>
              <strong>{t('issues.severityLabel')}:</strong> {t(`severities.${issue.severity}`)}
            </p>
            <p>
              <strong>{t('issues.priorityLabel')}:</strong> {issue.priorityScore}/100
            </p>
            <p>
              <strong>{t('issues.reportedByLabel')}:</strong> {issue.reporter.displayName}
            </p>
            {issue.assignedToName && (
              <p>
                <strong>{t('staff.assigneeColumn')}:</strong> {issue.assignedToName}
              </p>
            )}
            {issue.rejectionReasonCode && (
              <p>
                <strong>{t('workflow.rejectionReasonLabel')}:</strong>{' '}
                {t(`rejectionReasons.${issue.rejectionReasonCode}`)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {Array.from(
                  new Set([
                    issue.address.locality,
                    issue.address.city,
                    issue.address.district,
                    issue.address.state,
                    issue.address.pincode,
                  ]),
                )
                  .filter(Boolean)
                  .join(', ') ||
                  `${issue.location.coordinates[0]}, ${issue.location.coordinates[1]}`}
              </span>
            </p>
            <p>
              <strong>{t('issues.locationSourceLabel')}:</strong>{' '}
              {issue.locationSource === 'GPS' ? 'GPS' : t('issues.manualPin')}
              {issue.locationAccuracyM !== null ? ` (±${issue.locationAccuracyM}m)` : ''}
            </p>
            <p className="flex items-start gap-1.5">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400"
                aria-hidden="true"
              />
              <span>
                {issue.authority
                  ? `${t('issues.onboardedPrefix')}: ${issue.authority.name}${issue.departmentName ? ` (${issue.departmentName})` : ''}`
                  : t('issues.noAuthorityPublic')}
              </span>
            </p>
          </div>
        </div>

        <section className="space-y-3">
          <h2 className="text-base font-semibold">{t('issues.evidencePhotosTitle')}</h2>
          {issue.images.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-400">{t('issues.noPhotos')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {issue.images.map((img) => (
                <a
                  key={img.url}
                  href={img.url}
                  target="_blank"
                  rel="noreferrer"
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800"
                >
                  <img
                    src={img.url}
                    alt={`${issue.title} evidence`}
                    className="h-48 w-full object-cover"
                  />
                </a>
              ))}
            </div>
          )}
        </section>

        {issue.resolutionImages.length > 0 && (
          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h2 className="text-base font-semibold text-emerald-800 dark:text-emerald-300">
              {t('workflow.resolutionProofTitle')}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {issue.resolutionImages.map((img) => (
                <a
                  key={img.url}
                  href={img.url}
                  target="_blank"
                  rel="noreferrer"
                  className="overflow-hidden rounded-xl border border-emerald-300 dark:border-emerald-800"
                >
                  <img
                    src={img.url}
                    alt={`${issue.title} resolution proof`}
                    className="h-48 w-full object-cover"
                  />
                </a>
              ))}
            </div>
          </section>
        )}
      </article>

      {issue.communityResolution && (
        <CommunityResolutionPanel
          key={issue.id}
          id={issue.publicId}
          signedIn={Boolean(user)}
          check={issue.communityResolution}
        />
      )}
      <IssueWorkflowPanel issue={issue} user={user} />

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <h2 className="text-base font-semibold">{t('issues.timelineTitle')}</h2>
        </div>
        <ol className="mt-4 space-y-3">
          {issue.history.map((entry) => (
            <li
              key={entry.id}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <IssueStatusBadge status={entry.to} />
                <span className="text-slate-500">{new Date(entry.createdAt).toLocaleString()}</span>
              </div>
              {entry.remarks && (
                <p className="mt-1.5 text-slate-700 dark:text-slate-300">{entry.remarks}</p>
              )}
            </li>
          ))}
        </ol>
      </section>

      <IssueCommentsPanel
        publicId={issue.publicId}
        authorityId={issue.authority?.id ?? null}
        stateName={issue.address.state}
        user={user}
      />
    </div>
  );
}
