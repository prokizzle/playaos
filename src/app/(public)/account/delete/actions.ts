"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { createServiceClient } from "@/lib/supabase/server";

export async function deleteAccountAction(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();
      const profileId = user.id;

      // Fetch email before deleting for Resend contact cleanup
      const { data: profile } = await supabase.from("profiles").select("email").eq("id", profileId).single();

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

      if (profile?.email && process.env.RESEND_API_KEY) {
        const { enqueueResendFireAndForget, getResend } = await import("@/lib/email/resend-client");
        const resend = getResend();
        enqueueResendFireAndForget(() => resend.contacts.remove({ email: profile.email }));
      }

      invalidate.adminProfiles();
    },
    { action: "deleteAccountAction" },
  );
}
