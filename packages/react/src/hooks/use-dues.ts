import type { ApiClientError, DuesStatus } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeDuesParams } from "../query-keys.js";

interface UseDuesParams {
  userId?: string;
  /** Legacy camp year; a year matching several events fails with EVENT_REQUIRED (ADR-132). */
  year?: number;
  /** Canonical event ID. */
  eventId?: string;
}

export function useDues(params?: UseDuesParams): UseQueryResult<DuesStatus[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeDuesParams(params);
  return useQuery({
    queryKey: keys.dues.list(requestParams),
    // The client now returns a { data, nextCursor } envelope (PLA-779); this hook
    // surfaces the first page's rows. Use the client directly for cursor pagination.
    queryFn: () => client.dues.list(requestParams).then((r) => r.data),
    staleTime: 10_000,
    gcTime: 2 * 60_000,
  });
}
