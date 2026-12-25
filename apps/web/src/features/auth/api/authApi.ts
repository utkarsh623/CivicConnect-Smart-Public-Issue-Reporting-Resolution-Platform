import type {
  ForgotPasswordInput,
  LoginInput,
  PublicUser,
  RegisterInput,
  ResetPasswordInput,
  SessionInfo,
} from '@civicconnect/shared';
import { ApiClientError, apiFetch } from '../../../lib/apiClient';

export async function fetchMe(): Promise<PublicUser | null> {
  try {
    const { data } = await apiFetch<{ ok: true; user: PublicUser }>('/auth/me');
    return data.user;
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function loginRequest(input: LoginInput): Promise<PublicUser> {
  const { data } = await apiFetch<{ ok: true; user: PublicUser }>('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function registerRequest(
  input: RegisterInput,
  captchaToken?: string,
): Promise<PublicUser> {
  const { data } = await apiFetch<{ ok: true; user: PublicUser }>('/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(captchaToken ? { 'X-Captcha-Token': captchaToken } : {}),
    },
    body: JSON.stringify(input),
  });
  return data.user;
}

export async function logoutRequest(): Promise<void> {
  await apiFetch<{ ok: true }>('/auth/logout', { method: 'POST', skipRefresh: true });
}

export async function verifyEmailRequest(token: string): Promise<PublicUser> {
  const { data } = await apiFetch<{ ok: true; user: PublicUser }>('/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return data.user;
}

export async function resendVerificationRequest(): Promise<void> {
  await apiFetch<{ ok: true }>('/auth/resend-verification', { method: 'POST' });
}

export async function forgotPasswordRequest(input: ForgotPasswordInput): Promise<string> {
  const { data } = await apiFetch<{ ok: true; message: string }>('/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.message;
}

export async function resetPasswordRequest(input: ResetPasswordInput): Promise<void> {
  await apiFetch<{ ok: true }>('/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function fetchSessions(): Promise<SessionInfo[]> {
  const { data } = await apiFetch<{ ok: true; sessions: SessionInfo[] }>('/auth/sessions');
  return data.sessions;
}

export async function revokeSessionRequest(id: string): Promise<void> {
  await apiFetch<{ ok: true }>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function exportMyDataRequest(): Promise<Record<string, unknown>> {
  const { data } = await apiFetch<Record<string, unknown>>('/me/export');
  return data;
}

export async function deleteMyAccountRequest(): Promise<void> {
  await apiFetch<{ ok: true }>('/me', { method: 'DELETE' });
}
