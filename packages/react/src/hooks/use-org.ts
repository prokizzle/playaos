import type { ApiClientError, OrgConfig } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

export function useOrg(): UseQueryResult<OrgConfig, ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.org.get(),
    queryFn: () => client.org.get(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
}
