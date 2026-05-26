import type { ApiClientError, DuesStatus } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeDuesParams } from "../query-keys.js";

interface UseDuesParams {
  userId?: string;
  year?: number;
}

export function useDues(params?: UseDuesParams): UseQueryResult<DuesStatus[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeDuesParams(params);
  return useQuery({
    queryKey: keys.dues.list(requestParams),
    queryFn: () => client.dues.list(requestParams),
    staleTime: 10_000,
    gcTime: 2 * 60_000,
  });
}
