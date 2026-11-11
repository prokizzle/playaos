"use client";

import type { ApiClientError, Waiver } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

/** The active waiver for the camp year, or for `eventId` when the camp has several events that year. */
export function useActiveWaiver(orgId: string, opts?: { eventId?: string }): UseQueryResult<Waiver, ApiClientError> {
  const client = usePlayaOSClient();
  const eventId = opts?.eventId;
  return useQuery({
    queryKey: keys.waivers.active(orgId, eventId),
    queryFn: ({ signal }) => client.waivers.active(orgId, { eventId, signal }),
    enabled: Boolean(orgId),
  });
}
