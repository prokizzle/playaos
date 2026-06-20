import type { ApiClientError, Member, MemberRole } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeMembersParams } from "../query-keys.js";

interface UseMembersParams {
  role?: MemberRole;
  status?: string;
}

export function useMembers(params?: UseMembersParams): UseQueryResult<Member[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeMembersParams(params);
  return useQuery({
    queryKey: keys.members.list(requestParams),
    // Client returns a { data, nextCursor } envelope (PLA-779); surface the first page.
    queryFn: () => client.members.list(requestParams).then((r) => r.data),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}

export function useMember(id: string): UseQueryResult<Member, ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.members.get(id),
    queryFn: () => client.members.get(id),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    enabled: Boolean(id),
  });
}
