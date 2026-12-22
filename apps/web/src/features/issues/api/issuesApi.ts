import type {
  AllowedImageMime,
  AssignIssueInput,
  BulkAssignIssuesInput,
  CheckDuplicatesInput,
  CreateAbuseReportInput,
  CreateCommentInput,
  CreateIssueInput,
  DuplicateCandidate,
  IssueImageRef,
  ListIssuesQuery,
  LocationResolutionResult,
  MapIssuesQuery,
  MapIssuesResponse,
  NearbyIssuesQuery,
  NearbyIssuesResponse,
  PublicComment,
  PublicIssueDetail,
  PublicIssueSummary,
  ReopenIssueInput,
  StaffAssigneeSummary,
  StaffQueueQuery,
  TransitionIssueStatusInput,
  UpvoteResponse,
} from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

interface SignedUploadResponse {
  ok: true;
  objectKey: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export async function signIssueUpload(
  contentType: AllowedImageMime,
  sizeBytes: number,
): Promise<SignedUploadResponse> {
  const { data } = await apiFetch<SignedUploadResponse>('/uploads/sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType, sizeBytes }),
  });
  return data;
}

export async function putBinaryToSignedUrl(
  uploadUrl: string,
  file: Blob,
  contentType: AllowedImageMime,
): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });
  if (!res.ok) {
    throw new Error(`Direct media upload failed with status ${res.status}`);
  }
}

export async function verifyIssueUpload(objectKey: string): Promise<IssueImageRef> {
  const { data } = await apiFetch<{ ok: true; image: IssueImageRef }>('/uploads/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ objectKey }),
  });
  return data.image;
}

export async function uploadAndVerifyIssuePhoto(
  file: Blob,
  contentType: AllowedImageMime,
): Promise<IssueImageRef> {
  const signed = await signIssueUpload(contentType, file.size);
  await putBinaryToSignedUrl(signed.uploadUrl, file, contentType);
  return verifyIssueUpload(signed.objectKey);
}

export async function resolveJurisdictionForPin(
  lng: number,
  lat: number,
  category?: string,
): Promise<LocationResolutionResult> {
  const search = new URLSearchParams({ lng: String(lng), lat: String(lat) });
  if (category) {
    search.set('category', category);
  }
  const { data } = await apiFetch<LocationResolutionResult>(`/geo/resolve?${search.toString()}`);
  return data;
}

export async function createIssueReport(
  input: CreateIssueInput,
  captchaToken?: string,
): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>('/issues', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(captchaToken ? { 'X-Captcha-Token': captchaToken } : {}),
    },
    body: JSON.stringify(input),
  });
  return data.issue;
}

export interface PaginatedIssuesResult {
  items: PublicIssueSummary[];
  page: number;
  limit: number;
  total: number;
}

export async function fetchPublicIssues(
  query: Partial<ListIssuesQuery>,
): Promise<PaginatedIssuesResult> {
  const search = new URLSearchParams();
  if (query.q) search.set('q', query.q);
  if (query.category) search.set('category', query.category);
  if (query.status) search.set('status', query.status);
  if (query.severity) search.set('severity', query.severity);
  if (query.state) search.set('state', query.state);
  if (query.district) search.set('district', query.district);
  if (query.city) search.set('city', query.city);
  if (query.bbox) search.set('bbox', query.bbox);
  if (query.sort) search.set('sort', query.sort);
  if (query.page) search.set('page', String(query.page));
  if (query.limit) search.set('limit', String(query.limit));

  const qs = search.toString();
  const { data } = await apiFetch<{ ok: true } & PaginatedIssuesResult>(
    `/issues${qs ? `?${qs}` : ''}`,
  );
  return {
    items: data.items,
    page: data.page,
    limit: data.limit,
    total: data.total,
  };
}

export async function fetchIssueDetail(idOrPublicId: string): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>(
    `/issues/${encodeURIComponent(idOrPublicId)}`,
  );
  return data.issue;
}

export async function fetchMyIssues(page = 1, limit = 20): Promise<PaginatedIssuesResult> {
  const { data } = await apiFetch<{ ok: true } & PaginatedIssuesResult>(
    `/me/issues?page=${page}&limit=${limit}`,
  );
  return {
    items: data.items,
    page: data.page,
    limit: data.limit,
    total: data.total,
  };
}

export async function fetchMapIssues(query: Partial<MapIssuesQuery>): Promise<MapIssuesResponse> {
  const search = new URLSearchParams();
  if (query.bbox) search.set('bbox', query.bbox);
  if (query.zoom !== undefined) search.set('zoom', String(query.zoom));
  if (query.state) search.set('state', query.state);
  if (query.district) search.set('district', query.district);
  if (query.city) search.set('city', query.city);
  if (query.category) search.set('category', query.category);
  if (query.status) search.set('status', query.status);
  if (query.severity) search.set('severity', query.severity);
  if (query.mode) search.set('mode', query.mode);
  if (query.limit) search.set('limit', String(query.limit));

  const qs = search.toString();
  const { data } = await apiFetch<MapIssuesResponse>(`/issues/map${qs ? `?${qs}` : ''}`);
  return data;
}

export async function fetchNearbyIssues(query: NearbyIssuesQuery): Promise<NearbyIssuesResponse> {
  const search = new URLSearchParams({
    lng: String(query.lng),
    lat: String(query.lat),
    radius: String(query.radius),
    page: String(query.page),
    limit: String(query.limit),
  });
  if (query.category) search.set('category', query.category);
  if (query.status) search.set('status', query.status);
  if (query.severity) search.set('severity', query.severity);

  const { data } = await apiFetch<NearbyIssuesResponse>(`/issues/nearby?${search.toString()}`);
  return data;
}

export async function transitionIssueStatus(
  idOrPublicId: string,
  input: TransitionIssueStatusInput,
): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.issue;
}

export async function assignIssue(
  idOrPublicId: string,
  input: AssignIssueInput,
): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/assign`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.issue;
}

export async function confirmIssueResolution(
  idOrPublicId: string,
  remarks?: string,
): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(remarks ? { remarks } : {}),
    },
  );
  return data.issue;
}

export async function reopenIssue(
  idOrPublicId: string,
  input: ReopenIssueInput,
): Promise<PublicIssueDetail> {
  const { data } = await apiFetch<{ ok: true; issue: PublicIssueDetail }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/reopen`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.issue;
}

export async function fetchIssueComments(idOrPublicId: string): Promise<PublicComment[]> {
  const { data } = await apiFetch<{ ok: true; items: PublicComment[] }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/comments`,
  );
  return data.items;
}

export async function postIssueComment(
  idOrPublicId: string,
  input: CreateCommentInput,
): Promise<PublicComment> {
  const { data } = await apiFetch<{ ok: true; comment: PublicComment }>(
    `/issues/${encodeURIComponent(idOrPublicId)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.comment;
}

export interface StaffQueueItem extends PublicIssueSummary {
  assignedTo: string | null;
  assignedToName: string | null;
}

export interface StaffQueueResult {
  items: StaffQueueItem[];
  page: number;
  limit: number;
  total: number;
}

export async function fetchStaffQueue(query: Partial<StaffQueueQuery>): Promise<StaffQueueResult> {
  const search = new URLSearchParams();
  if (query.status) search.set('status', query.status);
  if (query.category) search.set('category', query.category);
  if (query.severity) search.set('severity', query.severity);
  if (query.assignedTo) search.set('assignedTo', query.assignedTo);
  if (query.sort) search.set('sort', query.sort);
  if (query.page) search.set('page', String(query.page));
  if (query.limit) search.set('limit', String(query.limit));

  const qs = search.toString();
  const { data } = await apiFetch<{ ok: true } & StaffQueueResult>(
    `/staff/queue${qs ? `?${qs}` : ''}`,
  );
  return { items: data.items, page: data.page, limit: data.limit, total: data.total };
}

export async function fetchStaffAssignees(): Promise<StaffAssigneeSummary[]> {
  const { data } = await apiFetch<{ ok: true; items: StaffAssigneeSummary[] }>('/staff/assignees');
  return data.items;
}

export async function bulkAssignIssues(
  input: BulkAssignIssuesInput,
): Promise<{ updatedIds: string[]; errors: { issueId: string; message: string }[] }> {
  const { data } = await apiFetch<{
    ok: true;
    updatedIds: string[];
    errors: { issueId: string; message: string }[];
  }>('/staff/bulk-assign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return { updatedIds: data.updatedIds, errors: data.errors };
}

export async function upvoteIssue(idOrPublicId: string): Promise<UpvoteResponse> {
  const { data } = await apiFetch<UpvoteResponse>(
    `/issues/${encodeURIComponent(idOrPublicId)}/upvote`,
    { method: 'POST' },
  );
  return data;
}

export async function removeIssueUpvote(idOrPublicId: string): Promise<UpvoteResponse> {
  const { data } = await apiFetch<UpvoteResponse>(
    `/issues/${encodeURIComponent(idOrPublicId)}/upvote`,
    { method: 'DELETE' },
  );
  return data;
}

export async function checkIssueDuplicates(
  input: CheckDuplicatesInput,
): Promise<DuplicateCandidate[]> {
  const { data } = await apiFetch<{ ok: true; candidates: DuplicateCandidate[] }>(
    '/issues/check-duplicates',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return data.candidates;
}

export async function submitAbuseReport(input: CreateAbuseReportInput): Promise<void> {
  await apiFetch('/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
