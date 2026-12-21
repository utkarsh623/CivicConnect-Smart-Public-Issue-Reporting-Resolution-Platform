import type {
  AuthorityPublicSummary,
  GeoUnitSummary,
  LocationResolutionResult,
} from '@civicconnect/shared';
import { apiFetch } from '../../../lib/apiClient';

export async function resolveCoordinates(
  lng: number,
  lat: number,
  category?: string,
): Promise<LocationResolutionResult> {
  const params = new URLSearchParams({ lng: String(lng), lat: String(lat) });
  if (category) params.set('category', category);
  const { data } = await apiFetch<LocationResolutionResult>(`/geo/resolve?${params.toString()}`);
  return data;
}

export async function fetchGeoUnits(params: {
  type?: 'STATE' | 'DISTRICT' | 'CITY' | 'WARD';
  parentId?: string;
}): Promise<GeoUnitSummary[]> {
  const search = new URLSearchParams();
  if (params.type) search.set('type', params.type);
  if (params.parentId) search.set('parentId', params.parentId);
  const { data } = await apiFetch<{ ok: true; items: GeoUnitSummary[] }>(
    `/geo/units?${search.toString()}`,
  );
  return data.items;
}

export async function fetchPublicAuthorities(): Promise<{
  items: AuthorityPublicSummary[];
  total: number;
}> {
  const { data } = await apiFetch<{
    ok: true;
    items: AuthorityPublicSummary[];
    total: number;
  }>('/authorities?limit=20');
  return { items: data.items, total: data.total };
}
