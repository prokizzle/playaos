import type { ApiClientError, Application, ApplicationStatus } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseApplicationsParams {
  status?: ApplicationStatus;
  year?: number;
}

export function useApplications(params?: UseApplicationsParams): UseQueryResult<Application[], ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.applications.list(params),
    queryFn: () => client.applications.list(params),
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
