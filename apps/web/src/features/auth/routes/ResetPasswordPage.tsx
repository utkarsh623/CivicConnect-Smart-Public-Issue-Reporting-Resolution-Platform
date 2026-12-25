import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { resetPasswordSchema, type ResetPasswordInput } from '@civicconnect/shared';
import { ApiClientError } from '../../../lib/apiClient';
import { useAuth } from '../hooks/useAuth';
import { resetPasswordRequest } from '../api/authApi';

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const [searchParams] = useSearchParams();
  const [done, setDone] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token: searchParams.get('token') ?? '' },
  });

  const onSubmit = async (values: ResetPasswordInput) => {
    setErrorMessage(null);
    try {
      await resetPasswordRequest(values);
      setUser(null);
      setDone(true);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Reset failed');
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('auth.resetTitle')}</h1>

      {done && (
        <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100">
          <p>{t('auth.resetSuccess')}</p>
          <Link to="/login" className="mt-2 inline-block font-semibold underline">
            {t('nav.login')}
          </Link>
        </div>
      )}

      {errorMessage && (
        <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-400">
          {errorMessage}
        </p>
      )}

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="mt-5 space-y-4" noValidate>
        <div>
          <label htmlFor="reset-token" className="block text-sm font-medium">
            {t('auth.tokenLabel')}
          </label>
          <input
            id="reset-token"
            type="text"
            {...register('token')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          {errors.token && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.token.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="reset-new-password" className="block text-sm font-medium">
            {t('auth.newPasswordLabel')}
          </label>
          <input
            id="reset-new-password"
            type="password"
            autoComplete="new-password"
            {...register('newPassword')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <p className="mt-1 text-xs text-slate-500">{t('auth.passwordHint')}</p>
          {errors.newPassword && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">
              {errors.newPassword.message}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-11 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {isSubmitting ? t('auth.submitting') : t('auth.resetSubmit')}
        </button>
      </form>
    </section>
  );
}
