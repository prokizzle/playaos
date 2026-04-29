import type { ApiClientError, DuesStatus } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseDuesParams {
  userId?: string;
  year?: number;
}

export function useDues(params?: UseDuesParams): UseQueryResult<DuesStatus[], ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.dues.list(params),
    queryFn: () => client.dues.list(params),
    staleTime: 10_000,
    gcTime: 2 * 60_000,
  });
}
