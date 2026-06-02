"use client";

import type { ApiClientError, Waiver } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

export function useActiveWaiver(orgId: string): UseQueryResult<Waiver, ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.waivers.active(orgId),
    queryFn: ({ signal }) => client.waivers.active(orgId, { signal }),
    enabled: Boolean(orgId),
  });
}
