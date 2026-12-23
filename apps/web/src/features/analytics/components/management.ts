import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AuthorityPublicSummary } from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

export type ManagedAuthority = AuthorityPublicSummary & {
  areas: string[];
  contactEmails: string[];
  isActive: boolean;
};
export const field =
  'mt-1 block w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-950';
export const primary =
  'min-h-11 rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
export const secondary =
  'min-h-11 rounded-lg border border-slate-300 px-3 py-2 font-medium hover:border-teal-600 disabled:opacity-50 dark:border-slate-600';
export const layout = 'grid gap-4 sm:grid-cols-2';
export const label = (code: string) =>
  code
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
export async function read<T>(path: string) {
  return (await apiFetch<T>(path)).data;
}

export function useAdminSave<T = unknown>(onSave?: (data: T) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      path,
      body,
      method = 'POST',
    }: {
      path: string;
      body: unknown;
      method?: 'POST' | 'PATCH';
    }) =>
      (
        await apiFetch<T>(path, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).data,
    onSuccess: async (data) => {
      await client.invalidateQueries({ queryKey: ['management'] });
      onSave?.(data);
    },
  });
}
