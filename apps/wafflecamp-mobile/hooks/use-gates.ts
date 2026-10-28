import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';
import type { GatesResponse } from '@/types/gates';

export const gatesQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: queryKeys.gates(userId),
    queryFn: () => api.get<GatesResponse>('/api/member/gates'),
    enabled: !!userId,
  });

export function useGates() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(gatesQueryOptions(userId));
}
