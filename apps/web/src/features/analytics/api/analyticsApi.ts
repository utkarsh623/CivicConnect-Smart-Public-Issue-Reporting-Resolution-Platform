import type {
  AnalyticsOverviewResponse,
  HotspotsResponse,
  PublicSummaryResponse,
  ScoringConfig,
} from '@civicconnect/shared';
import { API_BASE, apiFetch } from '../../../lib/apiClient';

export async function fetchAnalyticsOverview(params: {
  days?: number;
  state?: string;
  authorityId?: string;
}): Promise<AnalyticsOverviewResponse> {
  const search = new URLSearchParams();
  if (params.days) search.set('days', String(params.days));
  if (params.state) search.set('state', params.state);
  if (params.authorityId) search.set('authorityId', params.authorityId);
  const qs = search.toString();
  const { data } = await apiFetch<AnalyticsOverviewResponse>(
    `/admin/analytics/overview${qs ? `?${qs}` : ''}`,
  );
  return data;
}

export async function fetchPublicHotspots(days = 30, limit = 10): Promise<HotspotsResponse> {
  const { data } = await apiFetch<HotspotsResponse>(
    `/analytics/hotspots?days=${days}&limit=${limit}`,
  );
  return data;
}

export async function fetchPublicSummary(): Promise<PublicSummaryResponse> {
  const { data } = await apiFetch<PublicSummaryResponse>('/analytics/summary');
  return data;
}

export async function downloadAnalyticsCsv(params: {
  days?: number;
  state?: string;
  authorityId?: string;
}): Promise<string> {
  const search = new URLSearchParams();
  if (params.days) search.set('days', String(params.days));
  if (params.state) search.set('state', params.state);
  if (params.authorityId) search.set('authorityId', params.authorityId);
  const qs = search.toString();
  const res = await fetch(`${API_BASE}/admin/analytics/export.csv${qs ? `?${qs}` : ''}`, {
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`CSV export failed (${res.status})`);
  }
  return res.text();
}

export async function fetchScoringConfig(): Promise<ScoringConfig> {
  const { data } = await apiFetch<{ ok: true; config: ScoringConfig }>('/admin/config/scoring');
  return data.config;
}

export async function updateScoringConfig(config: ScoringConfig): Promise<ScoringConfig> {
  const { data } = await apiFetch<{ ok: true; config: ScoringConfig }>('/admin/config/scoring', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return data.config;
}
