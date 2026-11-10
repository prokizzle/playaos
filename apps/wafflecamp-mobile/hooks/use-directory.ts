import { queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useSelectedEventId } from '@/lib/event-scope';
import type { DirectoryFilters } from '@/lib/queries/profiles';
import { queryKeys } from '@/lib/query-keys';
import { fetchDirectory, fetchDirectoryMember } from '@/lib/services/directory-requests';
import { apiBaseUrl } from '@/lib/supabase';
import { isUuid } from '@/lib/uuid';
import { selectSessionUserIdOrEmpty } from '@/stores/auth-selectors';
import { useAuthStore } from '@/stores/auth-store';
import type { DirectoryMember } from '@/types/directory';

export type { DirectoryFilters };

export function directoryQueryOptions(
  search: string,
  offset: number,
  filters: DirectoryFilters,
  userId: string,
  eventId: string | null,
) {
  return queryOptions({
    queryKey: queryKeys.directoryApi(userId, apiBaseUrl, eventId, search, offset, filters),
    queryFn: () => fetchDirectory(search, offset, filters, eventId),
    enabled: !!userId,
  });
}

export function directoryMemberDetailQueryOptions(
  id: string,
  userId: string,
  eventId: string | null,
) {
  return queryOptions({
    queryKey: queryKeys.directoryMemberApi(userId, apiBaseUrl, eventId, id),
    queryFn: (): Promise<DirectoryMember> => fetchDirectoryMember(id, eventId),
    enabled: !!userId && isUuid(id),
  });
}

export function useDirectoryMemberDetail(id: string) {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(directoryMemberDetailQueryOptions(id, userId, useSelectedEventId()));
}

export function useDirectory(search: string, offset: number = 0, filters: DirectoryFilters = {}) {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(directoryQueryOptions(search, offset, filters, userId, useSelectedEventId()));
}

/** Infinite-scroll directory query — use for paginated member lists. */
export function useInfiniteDirectory(
  search: string,
  filters: DirectoryFilters = {},
  enabled: boolean = true,
) {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  const eventId = useSelectedEventId();
  return useInfiniteQuery({
    queryKey: queryKeys.directoryInfiniteApi(userId, apiBaseUrl, eventId, search, filters),
    queryFn: ({ pageParam = 0 }) => fetchDirectory(search, pageParam, filters, eventId),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    enabled: enabled && !!userId,
  });
}

const optionsSchema = z.object({
  myShelterId: z.string().nullable(),
  shiftTypes: z.array(z.object({ id: z.string(), name: z.string() })),
});

function directoryOptionsQuery(userId: string) {
  return queryOptions({
    queryKey: queryKeys.directoryOptionsApi(userId, apiBaseUrl),
    queryFn: async () =>
      optionsSchema.parse(await api.get<unknown>('/api/member/directory/options')),
    enabled: !!userId,
  });
}

export function myShelterQueryOptions(userId: string) {
  return {
    ...directoryOptionsQuery(userId),
    select: (data: z.infer<typeof optionsSchema>) => data.myShelterId,
  };
}

export function useMyShelter() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(myShelterQueryOptions(userId));
}

export interface ShiftOption {
  id: string;
  name: string;
}

export function shiftTypesQueryOptions(userId: string = '') {
  return {
    ...directoryOptionsQuery(userId),
    select: (data: z.infer<typeof optionsSchema>) => data.shiftTypes,
  };
}

export function useShiftTypes() {
  const userId = useAuthStore(selectSessionUserIdOrEmpty);
  return useQuery(shiftTypesQueryOptions(userId));
}
