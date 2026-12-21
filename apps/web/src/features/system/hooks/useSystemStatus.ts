import { useQuery } from '@tanstack/react-query';
import { fetchPlatformMeta, fetchReadiness } from '../api/systemApi';

export function useSystemStatus() {
  const metaQuery = useQuery({
    queryKey: ['system', 'meta'],
    queryFn: fetchPlatformMeta,
  });

  const readyQuery = useQuery({
    queryKey: ['system', 'ready'],
    queryFn: fetchReadiness,
  });

  return { metaQuery, readyQuery };
}
