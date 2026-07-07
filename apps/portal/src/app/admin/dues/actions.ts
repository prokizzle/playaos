"use server";

import { dbAdmin } from "@playa-os/db/client";
import { userPaymentStatus } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";

/** Payment reminders are handled by a third-party service. No-op. */
export async function sendPaymentNudge(userId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      // V2: admin gate (the no-op still needs to be gated — non-admins
      // shouldn't be able to enumerate member existence via the 404 path).
      // requireAdminContext already authenticates + resolves the profile, so
      // no separate requireAuth() call is needed (that path runs a second,
      // non-org-scoped profiles query that nothing here consumes).
      const { orgId } = await requireAdminContext();

      const [row] = await dbAdmin
        .select({ userId: userPaymentStatus.userId })
        .from(userPaymentStatus)
        .where(and(eq(userPaymentStatus.userId, userId), eq(userPaymentStatus.orgId, orgId)))
        .limit(1);
      if (!row) throw new Error("Member not found");
      // Email sending handled by third-party service.
    },
    { action: "sendPaymentNudge" },
  );
}

/** Bulk payment reminders are handled by a third-party service. No-op. */
export async function sendBulkPaymentNudge(userIds: string[]): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      // V2: admin gate first — even an empty input call needs to be gated,
      // otherwise non-admins can probe the action's existence + reachability
      // by submitting `[]` and getting a Result<{sent:0,failed:0}> success.
      await requireAdminContext();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkPaymentNudge" },
  );
}
