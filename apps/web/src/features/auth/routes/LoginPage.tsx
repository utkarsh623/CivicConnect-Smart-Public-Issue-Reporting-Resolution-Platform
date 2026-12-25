import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginSchema, type LoginInput } from '@civicconnect/shared';
import { ApiClientError } from '../../../lib/apiClient';
import { loginRequest } from '../api/authApi';
import { useAuth } from '../hooks/useAuth';

export function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { setUser } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const fromPath =
    typeof (location.state as { from?: unknown } | null)?.from === 'string'
      ? (location.state as { from: string }).from || '/account'
      : '/account';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginInput) => {
    setServerError(null);
    try {
      const user = await loginRequest(values);
      setUser(user);
      void navigate(fromPath, { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to sign in');
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('auth.loginTitle')}</h1>
      {(location.state as { emailVerified?: boolean } | null)?.emailVerified && (
        <p role="status" className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">
          {t('auth.verifySuccess')}
        </p>
      )}
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('auth.loginSubtitle')}</p>

      {serverError && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
        >
          {serverError}
        </p>
      )}

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="mt-5 space-y-4" noValidate>
        <div>
          <label htmlFor="login-email" className="block text-sm font-medium">
            {t('auth.emailLabel')}
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            {...register('email')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          {errors.email && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.email.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="login-password" className="block text-sm font-medium">
            {t('auth.passwordLabel')}
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            {...register('password')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          {errors.password && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.password.message}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-11 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-500 dark:text-slate-950"
        >
          {isSubmitting ? t('auth.submitting') : t('auth.submitLogin')}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <Link to="/forgot-password" className="underline hover:text-teal-700">
          {t('auth.forgotLink')}
        </Link>
        <span>
          {t('auth.needAccount')}{' '}
          <Link to="/register" className="font-semibold underline hover:text-teal-700">
            {t('nav.register')}
          </Link>
        </span>
      </div>
    </section>
  );
}
