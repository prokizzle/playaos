"use server";

import { dbAdmin } from "@playa-os/db/client";
import { notificationLog, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { checkPlanLimit } from "@playa-os/portal-data/gates/plan-limits";
import { getLinkForCategory } from "@playa-os/portal-data/notifications/broadcast";
import type { NotificationLogEntry } from "@playa-os/portal-data/notifications/log-types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, desc, eq, inArray } from "drizzle-orm";

type BroadcastAudience = "member" | "admin";

interface SendPushInput {
  audience: BroadcastAudience;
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
      if (input.audience !== "member" && input.audience !== "admin") {
        throw new ValidationError("A valid audience is required");
      }

      // The "admin" audience includes super_admins. Count recipients for the UI.
      const roles = input.audience === "admin" ? ["admin", "super_admin"] : ["member"];
      const recipients = await dbAdmin.query.profiles.findMany({
        where: and(eq(profiles.orgId, orgId), inArray(profiles.role, roles)),
        columns: { id: true },
      });
      const recipientIds = recipients.map((p) => p.id);

      // PLA-532: OneSignal removed. A single notification_log row is BOTH the audit record
      // and the in-app realtime toast — the realtime listener toasts every new row it
      // receives, so we must not insert twice. userIds:[] + data.role match
      // broadcastNotification's shape so delivery is consistent.
      await dbAdmin.insert(notificationLog).values({
        userIds: [],
        category: "admin_broadcast",
        title,
        body,
        data: {
          audience: input.audience,
          role: input.audience,
          sent_by: profileId,
          link: getLinkForCategory("admin_broadcast"),
        },
        status: "sent",
        sentAt: new Date().toISOString(),
        orgId,
      });

      invalidate.adminNotifications();

      return { recipients: recipientIds.length };
    },
    { action: "sendPushNotification" },
  );
}

export async function getNotificationHistory() {
  return withErrorHandling(
    async (): Promise<NotificationLogEntry[]> => {
      const { orgId } = await requireAdminContext();

      const data = await dbAdmin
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
