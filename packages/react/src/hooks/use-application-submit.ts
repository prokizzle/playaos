import type { ApiClientError, ApplicationCreatePayload, ApplicationCreateResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseApplicationSubmitOptions {
  /** Pass a PlayaOS IdP JWT (PLA-573) to submit on behalf of a known profile. */
  accessToken?: string;
}

export function useApplicationSubmit(
  options?: UseApplicationSubmitOptions,
): UseMutationResult<ApplicationCreateResponse, ApiClientError, ApplicationCreatePayload> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (payload: ApplicationCreatePayload) =>
      client.applications.create(payload, { accessToken: options?.accessToken }),
    onSuccess: () => {
      // Refresh any cached applications listings — the new row should appear.
      qc.invalidateQueries({ queryKey: keys.applications.all() });
    },
  });
}
