import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, MessageSquare } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommentKind, PublicUser } from '@civicconnect/shared';
import { can } from '@civicconnect/shared';
import { fetchIssueComments, postIssueComment } from '../api/issuesApi';

export function IssueCommentsPanel({
  publicId,
  authorityId,
  stateName,
  user = null,
}: {
  publicId: string;
  authorityId: string | null;
  stateName: string | null;
  user?: PublicUser | null | undefined;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [kind, setKind] = useState<CommentKind>('PUBLIC');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canPostInternal = Boolean(
    user &&
    can(user, 'issue:read_internal_notes', {
      authorityId,
      state: stateName,
    }),
  );

  const commentsQuery = useQuery({
    queryKey: ['issues', 'comments', publicId, user?.id],
    queryFn: () => fetchIssueComments(publicId),
  });

  const postMutation = useMutation({
    mutationFn: () => postIssueComment(publicId, { body: body.trim(), kind, attachments: [] }),
    onSuccess: async () => {
      setBody('');
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['issues', 'comments', publicId] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to post comment.');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 2) {
      setErrorMsg(t('comments.minLengthError'));
      return;
    }
    postMutation.mutate();
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
        <h2 className="text-base font-semibold">{t('comments.title')}</h2>
      </div>

      {commentsQuery.isPending && (
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('issues.loadingList')}</p>
      )}

      {commentsQuery.data && commentsQuery.data.length === 0 && (
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('comments.empty')}</p>
      )}

      {commentsQuery.data && commentsQuery.data.length > 0 && (
        <ul className="space-y-3">
          {commentsQuery.data.map((comment) => {
            const isInternal = comment.kind === 'INTERNAL';
            return (
              <li
                key={comment.id}
                className={`rounded-xl border p-3 text-xs ${
                  isInternal
                    ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{comment.authorDisplayName}</span>
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium dark:bg-slate-800">
                      {comment.authorRole}
                    </span>
                    {isInternal && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950 dark:bg-amber-900 dark:text-amber-100">
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{t('comments.internalBadge')}</span>
                      </span>
                    )}
                  </div>
                  <span className="text-slate-500">
                    {new Date(comment.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-line text-slate-800 dark:text-slate-200">
                  {comment.body}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {user?.isEmailVerified && (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
        >
          {canPostInternal && (
            <div className="flex flex-wrap gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 font-medium">
                <input
                  type="radio"
                  name="comment-kind"
                  checked={kind === 'PUBLIC'}
                  onChange={() => setKind('PUBLIC')}
                />
                <span>{t('comments.publicOption')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                <input
                  type="radio"
                  name="comment-kind"
                  checked={kind === 'INTERNAL'}
                  onChange={() => setKind('INTERNAL')}
                />
                <span>{t('comments.internalOption')}</span>
              </label>
            </div>
          )}

          <div>
            <label htmlFor="comment-body" className="sr-only">
              {t('comments.inputLabel')}
            </label>
            <textarea
              id="comment-body"
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                kind === 'INTERNAL'
                  ? t('comments.internalPlaceholder')
                  : t('comments.publicPlaceholder')
              }
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={postMutation.isPending}
            className="min-h-10 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {postMutation.isPending ? t('auth.submitting') : t('comments.submitBtn')}
          </button>
        </form>
      )}
    </section>
  );
}
