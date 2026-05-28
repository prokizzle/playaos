import type { ApiClientError, MemberDeactivateResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseDeactivateMemberOptions {
  /** Supabase admin JWT (camp admin/super_admin) authorizing the write. */
  accessToken?: string;
}

/**
 * Soft-deactivate a member profile (sets status to `inactive` via
 * `PATCH /api/embed/v1/admin/members/:id`, PLA-489 — never a hard delete).
 * Wraps `client.admin.members.deactivate`. On success it invalidates all cached
 * members listings.
 */
export function useDeactivateMember(
  options?: UseDeactivateMemberOptions,
): UseMutationResult<MemberDeactivateResponse, ApiClientError, string> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (memberId: string) =>
      client.admin.members.deactivate(memberId, { accessToken: options?.accessToken ?? "" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.members.all() });
    },
  });
}
