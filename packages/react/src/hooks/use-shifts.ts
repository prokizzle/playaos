import type { ApiClientError, Shift } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseShiftsParams {
  year?: number;
  fromDate?: string;
  toDate?: string;
  publishedOnly?: boolean;
}

export function useShifts(params?: UseShiftsParams): UseQueryResult<Shift[], ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.shifts.list(params),
    queryFn: () => client.shifts.list(params),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
