import { useMutation, useQueryClient } from '@tanstack/react-query';
import { COMMUNITY_RULE, type CommunityResolution, type CommunityVote } from '@civicconnect/shared';
import { Users, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../../lib/apiClient';

export function CommunityResolutionPanel({
  id,
  check,
  signedIn,
}: {
  id: string;
  check: CommunityResolution;
  signedIn: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (vote: CommunityVote) =>
      apiFetch('/issues/' + encodeURIComponent(id) + '/community-resolution', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vote }),
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['issues'] }),
        client.invalidateQueries({ queryKey: ['me', 'issues'] }),
      ]);
    },
  });
  const Icon = check.verified ? CheckCircle2 : Users;
  return (
    <section
      aria-labelledby="community-title"
      className="space-y-3 rounded-2xl border border-teal-300 bg-teal-50 p-5 text-sm text-slate-900 dark:border-teal-700 dark:bg-teal-950 dark:text-slate-100"
    >
      <h2 id="community-title" className="flex items-center gap-2 text-lg font-semibold">
        <Icon aria-hidden="true" className="size-5 shrink-0" />
        {t(check.verified ? 'community.verified' : 'community.title')}
      </h2>
      <p>{t('community.context')}</p>
      <div aria-live="polite" className="flex flex-wrap gap-3 font-semibold">
        <span>{t('community.fixed', { count: check.fixed })}</span>
        <span>{t('community.open', { count: check.open })}</span>
      </div>
      <p>{t('community.rule', COMMUNITY_RULE)}</p>
      {signedIn && check.canVote ? (
        <>
          <p>{t('community.ask')}</p>
          <div className="flex flex-wrap gap-2">
            {(['FIXED', 'OPEN'] as const).map((vote) => (
              <button
                type="button"
                key={vote}
                aria-pressed={check.myVote === vote}
                disabled={save.isPending || check.myVote === vote}
                className="min-h-11 rounded-lg border border-teal-700 px-4 py-2 font-semibold aria-pressed:bg-teal-700 aria-pressed:text-white"
                onClick={() => save.mutate(vote)}
              >
                {t('community.' + vote)}
              </button>
            ))}
            {check.myVote && (
              <button
                type="button"
                disabled={save.isPending}
                className="min-h-11 px-3 underline"
                onClick={() => save.mutate('WITHDRAW')}
              >
                {t('community.withdraw')}
              </button>
            )}
          </div>
        </>
      ) : signedIn ? (
        <p>{t('community.eligibility')}</p>
      ) : (
        <Link className="inline-block underline" to="/login">
          {t('community.login')}
        </Link>
      )}
      {save.isError && <p role="alert">{t('community.failed')}</p>}
      {save.isSuccess && <p role="status">{t('community.saved')}</p>}
    </section>
  );
}
