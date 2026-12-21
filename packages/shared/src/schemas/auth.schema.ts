import { z } from 'zod';
import { roleSchema } from '../constants/roles.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`)
  .refine((value) => /[a-zA-Z]/.test(value), 'Password must include at least one letter')
  .refine((value) => /\d/.test(value), 'Password must include at least one digit');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Valid email is required')
  .max(254);

export const localeSchema = z.enum(['en', 'hi']);
export type SupportedLocale = z.infer<typeof localeSchema>;

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: emailSchema,
  password: passwordSchema,
  locale: localeSchema.default('en'),
  acceptTerms: z.literal(true, {
    error: 'You must accept the Terms and Privacy Policy',
  }),
  confirmAge18Plus: z.literal(true, {
    error: 'CivicConnect is intended for users aged 18 and above',
  }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(PASSWORD_MAX_LENGTH),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Verification token is required').max(256),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Reset token is required').max(256),
  newPassword: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    locale: localeSchema.optional(),
  })
  .refine((data) => data.name !== undefined || data.locale !== undefined, {
    message: 'Provide at least one field to update',
  });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const updateUserRoleSchema = z.object({
  role: roleSchema,
  authorityId: z.string().trim().min(1).optional(),
  state: z.string().trim().min(2).max(60).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateUserRoleInput = z.infer<typeof updateUserRoleSchema>;

export const publicUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: emailSchema,
  role: roleSchema,
  authorityId: z.string().nullable(),
  state: z.string().nullable(),
  locale: localeSchema,
  isEmailVerified: z.boolean(),
  isActive: z.boolean(),
  createdAt: z.string().datetime(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const sessionInfoSchema = z.object({
  id: z.string().min(1),
  family: z.string().min(1),
  createdAt: z.string().datetime(),
  lastUsedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  isCurrent: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
