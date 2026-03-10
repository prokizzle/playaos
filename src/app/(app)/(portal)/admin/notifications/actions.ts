"use server";

import { and, desc, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { notificationLog, profiles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";
import { checkPlanLimit } from "@/lib/gates/plan-limits";
import { sendOneSignalNotification } from "@/lib/notifications/onesignal";

interface SendPushInput {
  segments: string[];
  title: string;
  body: string;
}

export async function sendPushNotification(input: SendPushInput) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // Verify admin role
      const profile = await db.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true },
      });

      if (!profile?.role || !["admin", "super_admin"].includes(profile.role)) {
        throw new Error("Admin access required");
      }

      await checkPlanLimit(orgId, "broadcasts");

      // Validate input
      if (!input.title || input.title.length > 100) {
        throw new Error("Title is required and must be 100 characters or less");
      }
      if (!input.body || input.body.length > 500) {
        throw new Error("Body is required and must be 500 characters or less");
      }
      if (!input.segments || input.segments.length === 0) {
        throw new Error("At least one segment is required");
      }

      // Send via OneSignal directly (no edge function)
      const result = await sendOneSignalNotification({
        segments: input.segments,
        title: input.title,
        body: input.body,
        category: "admin_broadcast",
      });

      if (!result.success) {
        // Log failure
        await db.insert(notificationLog).values({
          userIds: [],
          category: "admin_broadcast",
          title: input.title,
          body: input.body,
          data: { segments: input.segments, sent_by: profileId },
          status: "failed",
          error: result.error || "Unknown error",
          orgId,
        });
        throw new Error(result.error || "Failed to send notification");
      }

      // Log success
      await db.insert(notificationLog).values({
        userIds: [],
        category: "admin_broadcast",
        title: input.title,
        body: input.body,
        data: {
          segments: input.segments,
          sent_by: profileId,
          notification_id: result.notification_id,
        },
        status: "sent",
        sentAt: new Date().toISOString(),
        orgId,
      });

      invalidate.adminEmail();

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

export async function getNotificationHistory(): Promise<NotificationLogEntry[]> {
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
}
