import type { ApiClientError, MemberCreatePayload, MemberCreateResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseCreateMemberOptions {
  /** Supabase admin JWT (camp admin/super_admin) authorizing the write. */
  accessToken?: string;
}

/**
 * Create a camp member profile (`POST /api/embed/v1/admin/members`, PLA-489).
 * Wraps `client.admin.members.create`. On success it invalidates all cached
 * members listings so the new profile appears.
 */
export function useCreateMember(
  options?: UseCreateMemberOptions,
): UseMutationResult<MemberCreateResponse, ApiClientError, MemberCreatePayload> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (payload: MemberCreatePayload) =>
      client.admin.members.create(payload, { accessToken: options?.accessToken ?? "" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.members.all() });
    },
  });
}
