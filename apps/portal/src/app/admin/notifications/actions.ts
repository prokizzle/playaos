"use server";

import { db } from "@playa-os/db/client";
import { notificationLog } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/clerk";
import { checkPlanLimit } from "@playa-os/portal-data/gates/plan-limits";
import { sendOneSignalNotification } from "@playa-os/portal-data/notifications/onesignal";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { desc, eq } from "drizzle-orm";

interface SendPushInput {
  segments: string[];
  title: string;
  body: string;
}

export async function sendPushNotification(input: SendPushInput) {
  return withErrorHandling(
    async () => {
      // role comes from the auth context — no second profiles lookup needed.
      const { orgId, profileId, role } = await requireAdminContext();
      if (role !== "admin" && role !== "super_admin") {
        throw new ForbiddenError("Admin access required");
      }

      await checkPlanLimit(orgId, "broadcasts");

      // Trim before validate so whitespace-only inputs are rejected and the
      // logged/sent text matches what callers actually receive.
      const title = (input.title ?? "").trim();
      const body = (input.body ?? "").trim();
      if (!title || title.length > 100) {
        throw new ValidationError("Title is required and must be 100 characters or less");
      }
      if (!body || body.length > 500) {
        throw new ValidationError("Body is required and must be 500 characters or less");
      }
      if (!input.segments || input.segments.length === 0) {
        throw new ValidationError("At least one segment is required");
      }

      // Send via OneSignal directly (no edge function)
      const result = await sendOneSignalNotification({
        segments: input.segments,
        title,
        body,
        category: "admin_broadcast",
      });

      if (!result.success) {
        // Failure path — log the attempt then surface the error. The send
        // hasn't happened, so it's safe to throw here.
        try {
          await db.insert(notificationLog).values({
            userIds: [],
            category: "admin_broadcast",
            title,
            body,
            data: { segments: input.segments, sent_by: profileId },
            status: "failed",
            error: result.error || "Unknown error",
            orgId,
          });
        } catch (logErr) {
          logError(logErr, { action: "sendPushNotification.logFailure" });
        }
        throw new Error(result.error || "Failed to send notification");
      }

      // Success path — log best-effort. The OneSignal send already happened
      // and is non-idempotent; if the audit-log insert fails we MUST NOT
      // surface that as an action failure (the UI would retry and duplicate
      // the push).
      try {
        await db.insert(notificationLog).values({
          userIds: [],
          category: "admin_broadcast",
          title,
          body,
          data: {
            segments: input.segments,
            sent_by: profileId,
            notification_id: result.notification_id,
          },
          status: "sent",
          sentAt: new Date().toISOString(),
          orgId,
        });
      } catch (logErr) {
        logError(logErr, { action: "sendPushNotification.logSuccess" });
      }

      invalidate.adminNotifications();

      return { recipients: result.recipients as number };
    },
    { action: "sendPushNotification" },
  );
}

export type NotificationLogEntry = {
  id: string;
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: string | null;
  error: string | null;
  sent_at: string | null;
  created_at: string;
};

export async function getNotificationHistory() {
  return withErrorHandling(
    async (): Promise<NotificationLogEntry[]> => {
      const { orgId } = await requireAdminContext();

      const data = await db
        .select({
          id: notificationLog.id,
          category: notificationLog.category,
          title: notificationLog.title,
          body: notificationLog.body,
          data: notificationLog.data,
          status: notificationLog.status,
          error: notificationLog.error,
          sentAt: notificationLog.sentAt,
          createdAt: notificationLog.createdAt,
        })
        .from(notificationLog)
        .where(eq(notificationLog.orgId, orgId))
        .orderBy(desc(notificationLog.createdAt))
        .limit(20);

      return data.map((row) => ({
        id: row.id,
        category: row.category,
        title: row.title,
        body: row.body,
        data: (row.data ?? {}) as Record<string, unknown>,
        status: row.status,
        error: row.error,
        sent_at: row.sentAt,
        created_at: row.createdAt,
      }));
    },
    { action: "getNotificationHistory" },
  );
}
