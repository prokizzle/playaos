"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, profiles, shiftSignups } from "@/lib/drizzle/schema/schema";

export async function deleteAccountAction(): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const orgId = await getDefaultOrgId();
      const profileId = user.id;

      // Fetch clerkUserId and email before deleting
      const profile = await db.query.profiles.findFirst({
        columns: { clerkUserId: true, email: true },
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

      // Delete Clerk user (which will trigger the webhook to clean up the profile)
      if (profile?.clerkUserId) {
        const clerk = await clerkClient();
        await clerk.users.deleteUser(profile.clerkUserId);
      } else {
        // No Clerk user linked — delete the profile record directly
        await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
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
