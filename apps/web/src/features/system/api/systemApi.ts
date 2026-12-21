import type { PlatformMeta, ReadyResponse } from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

export async function fetchPlatformMeta(): Promise<PlatformMeta> {
  const { data } = await apiFetch<PlatformMeta>('/meta');
  return data;
}

export async function fetchReadiness(): Promise<ReadyResponse> {
  const { data } = await apiFetch<ReadyResponse>('/ready', { allowStatus: [503] });
  return data;
}
