import type { ApiClientError, Application, ApplicationStatus } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys, normalizeApplicationsParams } from "../query-keys.js";

interface UseApplicationsParams {
  status?: ApplicationStatus;
  year?: number;
  /** One event's applications (ADR-132). */
  eventId?: string;
}

export function useApplications(params?: UseApplicationsParams): UseQueryResult<Application[], ApiClientError> {
  const client = usePlayaOSClient();
  const requestParams = normalizeApplicationsParams(params);
  return useQuery({
    queryKey: keys.applications.list(requestParams),
    // Client returns a { data, nextCursor } envelope (PLA-779); surface the first page.
    queryFn: () => client.applications.list(requestParams).then((r) => r.data),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
