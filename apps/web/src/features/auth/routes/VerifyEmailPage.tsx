import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../../../lib/apiClient';
import { verifyEmailRequest } from '../api/authApi';
import { notifyEmailVerified, useAuth } from '../hooks/useAuth';

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user: currentUser, setUser, isLoading } = useAuth();
  const [token, setToken] = useState(searchParams.get('token') ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (busy || isLoading) return;
    setBusy(true);
    try {
      const user = await verifyEmailRequest(token.trim());
      // Email verification does not create a login session.
      notifyEmailVerified();
      if (currentUser?.id === user.id) {
        setUser(user);
        void navigate('/account', { replace: true, state: { verifiedId: user.id } });
      } else {
        void navigate('/login', { replace: true, state: { emailVerified: true } });
      }
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Verification failed');
      setBusy(false);
    }
  };

  if (isLoading) return <p role="status">{t('auth.submitting')}</p>;
  if (currentUser?.isEmailVerified && !busy) return <Navigate to="/account" replace />;

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('auth.verifyTitle')}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('auth.verifyBody')}</p>

      {errorMessage && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
        >
          {errorMessage}
        </p>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
        <div>
          <label htmlFor="verify-token" className="block text-sm font-medium">
            {t('auth.tokenLabel')}
          </label>
          <input
            id="verify-token"
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="min-h-11 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {busy ? t('auth.submitting') : t('auth.verifySubmit')}
        </button>
      </form>

      <p className="mt-4 text-center text-xs">
        <Link to="/account" className="underline">
          {t('nav.account')}
        </Link>
      </p>
    </section>
  );
}
