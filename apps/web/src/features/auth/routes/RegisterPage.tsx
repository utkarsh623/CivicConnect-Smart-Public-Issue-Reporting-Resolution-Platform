import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { emailSchema, passwordSchema } from '@civicconnect/shared';
import { ApiClientError } from '../../../lib/apiClient';
import { getTurnstileSiteKey, TurnstileWidget } from '../../../components/ui/TurnstileWidget';
import { registerRequest } from '../api/authApi';
import { useAuth } from '../hooks/useAuth';

const registerFormSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z
    .boolean()
    .refine((v) => v === true, 'You must accept the Terms and Privacy Policy'),
  confirmAge18Plus: z
    .boolean()
    .refine((v) => v === true, 'CivicConnect is intended for users aged 18 and above'),
});

type RegisterFormValues = z.infer<typeof registerFormSchema>;

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const turnstileSiteKey = getTurnstileSiteKey();
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      acceptTerms: false,
      confirmAge18Plus: false,
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    if (turnstileSiteKey && !captchaToken) {
      setServerError(t('captcha.requiredError'));
      return;
    }
    try {
      const user = await registerRequest(
        {
          name: values.name,
          email: values.email,
          password: values.password,
          locale: i18n.language === 'hi' ? 'hi' : 'en',
          acceptTerms: true,
          confirmAge18Plus: true,
        },
        captchaToken ?? undefined,
      );
      setUser(user);
      void navigate('/account', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to register');
      if (turnstileSiteKey) {
        setCaptchaToken(null);
        setCaptchaResetKey((k) => k + 1);
      }
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-2xl font-bold">{t('auth.registerTitle')}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {t('auth.registerSubtitle')}
      </p>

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
          <label htmlFor="reg-name" className="block text-sm font-medium">
            {t('auth.nameLabel')}
          </label>
          <input
            id="reg-name"
            type="text"
            autoComplete="name"
            {...register('name')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          {errors.name && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.name.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-sm font-medium">
            {t('auth.emailLabel')}
          </label>
          <input
            id="reg-email"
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
          <label htmlFor="reg-password" className="block text-sm font-medium">
            {t('auth.passwordLabel')}
          </label>
          <input
            id="reg-password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('auth.passwordHint')}
          </p>
          {errors.password && (
            <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.password.message}</p>
          )}
        </div>

        <div className="space-y-2 pt-1 text-xs">
          <div className="flex flex-wrap gap-4 text-sm text-teal-700 underline dark:text-teal-300">
            <Link to="/terms" target="_blank" rel="noopener noreferrer">
              {t('legal.termsTitle')}
            </Link>
            <Link to="/privacy" target="_blank" rel="noopener noreferrer">
              {t('legal.privacyTitle')}
            </Link>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" {...register('acceptTerms')} className="mt-0.5 h-4 w-4" />
            <span>{t('auth.acceptTermsLabel')}</span>
          </label>
          {errors.acceptTerms && (
            <p className="text-red-700 dark:text-red-400">{errors.acceptTerms.message}</p>
          )}

          <label className="flex items-start gap-2">
            <input type="checkbox" {...register('confirmAge18Plus')} className="mt-0.5 h-4 w-4" />
            <span>{t('auth.confirmAgeLabel')}</span>
          </label>
          {errors.confirmAge18Plus && (
            <p className="text-red-700 dark:text-red-400">{errors.confirmAge18Plus.message}</p>
          )}
        </div>

        <TurnstileWidget
          siteKey={turnstileSiteKey}
          resetKey={captchaResetKey}
          onTokenChange={setCaptchaToken}
        />

        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-11 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-500 dark:text-slate-950"
        >
          {isSubmitting ? t('auth.submitting') : t('auth.submitRegister')}
        </button>
      </form>

      <p className="mt-4 text-center text-xs text-slate-600 dark:text-slate-400">
        {t('auth.haveAccount')}{' '}
        <Link to="/login" className="font-semibold underline hover:text-teal-700">
          {t('nav.login')}
        </Link>
      </p>
    </section>
  );
}
