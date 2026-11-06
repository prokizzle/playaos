import type { ApiClientError, Shift } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeShiftsParams } from "../query-keys.js";

interface UseShiftsParams {
  year?: number;
  /** Canonical event (ADR-132); takes precedence over `year` on the server. */
  eventId?: string;
  fromDate?: string;
  toDate?: string;
  publishedOnly?: boolean;
}

export function useShifts(params?: UseShiftsParams): UseQueryResult<Shift[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeShiftsParams(params);
  return useQuery({
    queryKey: keys.shifts.list(requestParams),
    // Client returns a { data, nextCursor } envelope (PLA-779); surface the first page.
    queryFn: () => client.shifts.list(requestParams).then((r) => r.data),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
