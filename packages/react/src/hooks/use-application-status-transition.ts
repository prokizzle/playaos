import type { ApiClientError, ApplicationStatus, ApplicationTransitionResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseApplicationStatusTransitionOptions {
  /** Supabase admin JWT (camp admin/super_admin) authorizing the write. */
  accessToken?: string;
}

/** Mutation variables for {@link useApplicationStatusTransition}. */
export interface ApplicationStatusTransitionVariables {
  applicationId: string;
  to: ApplicationStatus;
  rejectionReason?: string;
}

/**
 * Transition an application through the review state machine
 * (`PATCH /api/embed/v1/admin/applications/:id`, PLA-489). Wraps
 * `client.admin.applications.transition`. On success it invalidates all cached
 * applications listings so the new status is reflected.
 */
export function useApplicationStatusTransition(
  options?: UseApplicationStatusTransitionOptions,
): UseMutationResult<ApplicationTransitionResponse, ApiClientError, ApplicationStatusTransitionVariables> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ applicationId, to, rejectionReason }: ApplicationStatusTransitionVariables) =>
      client.admin.applications.transition(
        applicationId,
        { to, ...(rejectionReason !== undefined ? { rejectionReason } : {}) },
        { accessToken: options?.accessToken ?? "" },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.applications.all() });
    },
  });
}
