import type {
  AbuseReportStatus,
  ModerationDecisionInput,
  ModerationQueueResponse,
  PublicAbuseReport,
} from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

export async function fetchModerationQueue(params: {
  status?: AbuseReportStatus;
  page?: number;
  limit?: number;
}): Promise<ModerationQueueResponse> {
  const search = new URLSearchParams();
  if (params.status) search.set('status', params.status);
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  const qs = search.toString();
  const { data } = await apiFetch<ModerationQueueResponse>(
    `/moderation/queue${qs ? `?${qs}` : ''}`,
  );
  return data;
}

export async function submitModerationDecision(
  reportId: string,
  input: ModerationDecisionInput,
): Promise<PublicAbuseReport> {
  const { data } = await apiFetch<{ ok: true; report: PublicAbuseReport }>(
    `/moderation/${encodeURIComponent(reportId)}/decision`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.report;
}
