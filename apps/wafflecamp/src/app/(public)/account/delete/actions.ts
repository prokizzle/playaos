"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";

export async function deleteAccountAction(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      // Self-service account deletion has no v1 endpoint yet (deferred row).
      assertLegacyBackend("Account deletion");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const profileId = user.id;

      // Clean up related data — log failures but still proceed with account deletion
      const cleanupTables = ["applications", "shift_signups"] as const;
      for (const table of cleanupTables) {
        const { error: cleanupError } = await supabase.from(table).delete().eq("user_id", profileId);
        if (cleanupError) {
          logError(cleanupError, { action: "deleteAccountAction.cleanup", extra: { profileId, table } });
        }
      }

      const { error } = await supabase.auth.admin.deleteUser(profileId);
      if (error) throw error;

      // Resend contacts removed — no contact sync needed

      invalidate.adminProfiles();
    },
    { action: "deleteAccountAction" },
  );
}
