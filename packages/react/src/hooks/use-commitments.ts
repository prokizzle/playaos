import type { ApiClientError, Commitment } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

/**
 * Active commitment definitions for the camp's current year (PLA-682). Powers the
 * dynamic commitments section of <ApplicationForm>. Cached like useOrg — defs
 * change rarely during a year.
 */
export function useCommitments(): UseQueryResult<Commitment[], ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.commitments.list(),
    queryFn: async () => (await client.commitments.list()).commitments,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
}
