"use server";

import { and, eq } from "drizzle-orm";

import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { applications, profiles, shiftSignups } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { createServiceClient } from "@/lib/supabase/server";

export async function deleteAccountAction(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const orgId = await getDefaultOrgId();
      const profileId = user.id;

      // Fetch email before deleting for Resend contact cleanup
      const profile = await db.query.profiles.findFirst({
        columns: { email: true },
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      });

      // Clean up related data -- log failures but still proceed with account deletion
      const cleanupOps = [
        { table: "applications" as const, fn: () => db.delete(applications).where(and(eq(applications.userId, profileId), eq(applications.orgId, orgId))) },
        { table: "shift_signups" as const, fn: () => db.delete(shiftSignups).where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId))) },
      ];
      for (const { table, fn } of cleanupOps) {
        try {
          await fn();
        } catch (cleanupError) {
          logError(cleanupError, { action: "deleteAccountAction.cleanup", extra: { profileId, table } });
        }
      }

      // Delete auth user via Supabase admin (auth not migrated yet)
      const supabase = createServiceClient();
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
