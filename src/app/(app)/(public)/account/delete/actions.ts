"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, profiles, shiftSignups } from "@/lib/drizzle/schema/schema";

async function deleteSupabaseUser(supabaseUserId: string) {
  const supabase = createServiceClient();
  const { error } = await supabase.auth.admin.deleteUser(supabaseUserId);
  if (!error) return;

  const message = error.message?.toLowerCase() ?? "";
  if (message.includes("not found") || message.includes("does not exist")) return;
  throw new Error(error.message || "Failed to delete user");
}

export async function deleteAccountAction(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const orgId = await getDefaultOrgId();
      const profileId = user.id;

      // Fetch auth IDs and email before deleting.
      const profile = await db.query.profiles.findFirst({
        columns: { supabaseUserId: true, clerkUserId: true, email: true },
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      });

      // Clean up related data -- log failures but still proceed with account deletion
      const cleanupOps = [
        {
          table: "applications" as const,
          fn: () =>
            db.delete(applications).where(and(eq(applications.userId, profileId), eq(applications.orgId, orgId))),
        },
        {
          table: "shift_signups" as const,
          fn: () =>
            db.delete(shiftSignups).where(and(eq(shiftSignups.userId, profileId), eq(shiftSignups.orgId, orgId))),
        },
      ];
      for (const { table, fn } of cleanupOps) {
        try {
          await fn();
        } catch (cleanupError) {
          logError(cleanupError, { action: "deleteAccountAction.cleanup", extra: { profileId, table } });
        }
      }

      // Delete profile first so the org-scoped data is gone even if auth cleanup fails.
      // Auth deletion is best-effort: if it fails the user can re-onboard and the old
      // auth account will be linked to the new profile via email match.
      await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));

      if (profile?.supabaseUserId) {
        await deleteSupabaseUser(profile.supabaseUserId).catch((err) =>
          logError(err, { action: "deleteAccountAction.supabase", extra: { profileId } }),
        );
      }
      const clerkUserId = profile?.clerkUserId;
      if (clerkUserId) {
        clerkClient()
          .then((clerk) => clerk.users.deleteUser(clerkUserId))
          .catch((err) => logError(err, { action: "deleteAccountAction.clerk", extra: { profileId } }));
      }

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
