"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { userPaymentStatus } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";

/** Payment reminders are handled by a third-party service. No-op. */
export async function sendPaymentNudge(userId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      // V2: admin gate before tenant lookup. Also scopes the userPaymentStatus
      // SELECT by orgId so non-admins can't enumerate members via 404s.
      // requireAdminContext already authenticates + resolves the profile, so
      // no separate requireAuth() call is needed (that path runs a second,
      // non-org-scoped profiles query that nothing here consumes).
      const { orgId } = await requireAdminContext();

      const [row] = await db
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
