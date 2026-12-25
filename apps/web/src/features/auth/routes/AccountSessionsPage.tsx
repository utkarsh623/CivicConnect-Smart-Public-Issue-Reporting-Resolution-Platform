import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  deleteMyAccountRequest,
  exportMyDataRequest,
  fetchSessions,
  resendVerificationRequest,
  revokeSessionRequest,
} from '../api/authApi';
import { useAuth } from '../hooks/useAuth';

export function AccountSessionsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const queryClient = useQueryClient();
  const { user, setUser } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: fetchSessions,
    enabled: Boolean(user),
  });

  const revokeMutation = useMutation({
    mutationFn: revokeSessionRequest,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
  });

  const resendMutation = useMutation({
    mutationFn: resendVerificationRequest,
    onSuccess: () => setNotice(t('auth.verificationSent')),
  });

  const handleExport = async () => {
    const data = await exportMyDataRequest();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'civicconnect-my-data.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDelete = async () => {
    await deleteMyAccountRequest();
    setUser(null);
    queryClient.clear();
    void navigate('/', { replace: true });
  };

  if (!user) return null;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-2xl font-bold">{t('auth.accountTitle')}</h1>
        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">{t('auth.nameLabel')}</dt>
            <dd className="font-medium">{user.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t('auth.emailLabel')}</dt>
            <dd className="font-medium">{user.email}</dd>
            <dt className="mt-2 text-xs text-slate-500">{t('management.accountId')}</dt>
            <dd className="break-all font-mono text-sm select-all">{user.id}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Role</dt>
            <dd className="font-medium">{user.role}</dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${
              user.isEmailVerified
                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
            }`}
          >
            {user.isEmailVerified ? t('auth.verifiedBadge') : t('auth.unverifiedBadge')}
          </span>

          {!user.isEmailVerified && (
            <button
              type="button"
              onClick={() => resendMutation.mutate()}
              disabled={resendMutation.isPending}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {t('auth.resendVerification')}
            </button>
          )}
        </div>

        {user.isEmailVerified &&
          (state as { verifiedId?: string } | null)?.verifiedId === user.id && (
            <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">
              {t('auth.verifySuccess')}
            </p>
          )}
        {!user.isEmailVerified && notice && (
          <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{t('auth.sessionsTitle')}</h2>
        {sessionsQuery.isLoading && <p className="mt-2 text-sm text-slate-500">Loading...</p>}
        {sessionsQuery.data && sessionsQuery.data.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">{t('auth.noSessions')}</p>
        )}
        {sessionsQuery.data && sessionsQuery.data.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {sessionsQuery.data.map((session) => (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div>
                  <span className="font-medium">
                    Session {session.id.slice(-6)}
                    {session.isCurrent ? ` (${t('auth.currentSession')})` : ''}
                  </span>
                  <p className="text-xs text-slate-500">
                    Last used: {new Date(session.lastUsedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revokeMutation.mutate(session.id)}
                  className="rounded-lg border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
                >
                  {t('auth.revokeSession')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{t('auth.privacyTitle')}</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('auth.exportData')}
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-10 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
            >
              {t('auth.deleteAccount')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="min-h-10 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
            >
              {t('auth.confirmDeleteAccount')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
