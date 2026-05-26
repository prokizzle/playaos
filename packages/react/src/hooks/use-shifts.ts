import type { ApiClientError, Shift } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeShiftsParams } from "../query-keys.js";

interface UseShiftsParams {
  year?: number;
  fromDate?: string;
  toDate?: string;
  publishedOnly?: boolean;
}

export function useShifts(params?: UseShiftsParams): UseQueryResult<Shift[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeShiftsParams(params);
  return useQuery({
    queryKey: keys.shifts.list(requestParams),
    queryFn: () => client.shifts.list(requestParams),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
