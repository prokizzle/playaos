import type { ApiClientError, MemberUpdatePayload, MemberUpdateResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseUpdateMemberOptions {
  /** Supabase admin JWT (camp admin/super_admin) authorizing the write. */
  accessToken?: string;
}

/** Mutation variables for {@link useUpdateMember}. */
export interface UpdateMemberVariables {
  memberId: string;
  patch: MemberUpdatePayload;
}

/**
 * Update an existing member profile
 * (`PATCH /api/embed/v1/admin/members/:id`, PLA-489). Wraps
 * `client.admin.members.update`. On success it invalidates all cached members
 * listings so edits are reflected.
 */
export function useUpdateMember(
  options?: UseUpdateMemberOptions,
): UseMutationResult<MemberUpdateResponse, ApiClientError, UpdateMemberVariables> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ memberId, patch }: UpdateMemberVariables) =>
      client.admin.members.update(memberId, patch, { accessToken: options?.accessToken ?? "" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.members.all() });
    },
  });
}
