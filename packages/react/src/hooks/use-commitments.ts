import type { ApiClientError, Commitment } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

/**
 * Active commitment definitions for the camp's configured year, or for `eventId` when the camp has
 * several events that year (PLA-682, ADR-132). Powers the dynamic commitments section of
 * <ApplicationForm>. Cached like useOrg — defs change rarely during a year.
 */
export function useCommitments(opts?: { eventId?: string }): UseQueryResult<Commitment[], ApiClientError> {
  const client = usePlayaOSClient();
  const eventId = opts?.eventId;
  return useQuery({
    queryKey: keys.commitments.list(eventId),
    queryFn: async ({ signal }) => (await client.commitments.list({ eventId, signal })).commitments,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
}
