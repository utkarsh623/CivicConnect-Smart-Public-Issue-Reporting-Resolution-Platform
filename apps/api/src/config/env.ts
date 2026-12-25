import { z } from 'zod';

export const defaultPrivacyVersion = '2026-12-r3';

const optionalBoolFromString = z
  .enum(['true', 'false'])
  .optional()
  .transform((val) => (val === undefined ? undefined : val === 'true'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  SERVE_WEB: optionalBoolFromString,
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  MONGO_URI: z
    .string()
    .min(1, 'MONGO_URI is required')
    .refine(
      (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      'MONGO_URI must start with mongodb:// or mongodb+srv://',
    ),
  REDIS_URL: z
    .string()
    .min(1, 'REDIS_URL is required')
    .refine(
      (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
      'REDIS_URL must start with redis:// or rediss://',
    ),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  CSRF_SECRET: z.string().min(32, 'CSRF_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().min(2).default('15m'),
  JWT_REFRESH_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  COOKIE_SECURE: optionalBoolFromString,
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_USER: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  SMTP_PASS: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  EMAIL_FROM: z.string().min(3).default('CivicConnect <no-reply@civicconnect.example.in>'),
  TERMS_VERSION: z.string().min(1).default('2026-12'),
  PRIVACY_VERSION: z.string().min(1).default(defaultPrivacyVersion),
  S3_ENDPOINT: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .pipe(z.string().url('S3_ENDPOINT must be a valid URL').optional()),
  S3_REGION: z.string().min(1).default('auto'),
  S3_BUCKET: z.string().min(1).default('civicconnect-media'),
  S3_ACCESS_KEY_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  S3_SECRET_ACCESS_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  S3_PUBLIC_BASE_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .pipe(z.string().url('S3_PUBLIC_BASE_URL must be a valid URL').optional()),
  S3_FORCE_PATH_STYLE: optionalBoolFromString,
  CAPTCHA_PROVIDER: z.enum(['none', 'turnstile']).default('none'),
  CAPTCHA_SECRET_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  SECURITY_CONTACT_EMAIL: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined)
    .pipe(z.string().email().optional()),
  SENTRY_DSN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  METRICS_AUTH_TOKEN: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  APP_RELEASE: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
});

const validatedEnvSchema = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production') {
    const seen = new Set<string>();
    for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CSRF_SECRET'] as const) {
      const value = env[key].trim();
      if (value.length < 32 || /^replace-with-local-dev-/i.test(value) || seen.has(value)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Use a unique production signing secret of at least 32 characters',
        });
      }
      seen.add(value);
    }
  }
  if (env.CAPTCHA_PROVIDER === 'turnstile' && !env.CAPTCHA_SECRET_KEY) {
    ctx.addIssue({
      code: 'custom',
      path: ['CAPTCHA_SECRET_KEY'],
      message: 'Required when CAPTCHA_PROVIDER is turnstile',
    });
  }
  if (
    env.S3_ENDPOINT ||
    env.S3_ACCESS_KEY_ID ||
    env.S3_SECRET_ACCESS_KEY ||
    env.S3_PUBLIC_BASE_URL
  ) {
    for (const key of ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Required when S3 storage is configured',
        });
      }
    }
  }
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(rawEnv: Record<string, string | undefined> = process.env): AppEnv {
  const normalized =
    rawEnv.API_PORT === undefined && rawEnv.PORT !== undefined
      ? { ...rawEnv, API_PORT: rawEnv.PORT }
      : rawEnv;
  const parsed = validatedEnvSchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
