import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@civicconnect/shared';
import { ApiClientError } from '../../../lib/apiClient';
import { forgotPasswordRequest } from '../api/authApi';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const onSubmit = async (values: ForgotPasswordInput) => {
    setErrorMessage(null);
    setMessage(null);
    try {
      const msg = await forgotPasswordRequest(values);
      setMessage(msg);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Request failed');
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('auth.forgotTitle')}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('auth.forgotBody')}</p>

      {message && (
        <p className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100">
          {message}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-400">
          {errorMessage}
        </p>
      )}

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="mt-5 space-y-4" noValidate>
        <div>
          <label htmlFor="forgot-email" className="block text-sm font-medium">
            {t('auth.emailLabel')}
          </label>
          <input
            id="forgot-email"
            type="email"
            {...register('email')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          {errors.email && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.email.message}</p>
          )}
        </div>
        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-11 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {isSubmitting ? t('auth.submitting') : t('auth.forgotSubmit')}
        </button>
      </form>

      <p className="mt-4 text-center text-xs">
        <Link to="/login" className="underline">
          {t('nav.login')}
        </Link>
      </p>
    </section>
  );
}
