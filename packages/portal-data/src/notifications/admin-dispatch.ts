import { InvalidNotificationRecipientError, listNotifications } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { notificationLog, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { enqueue } from "@playa-os/queue";
import { and, count, eq, inArray } from "drizzle-orm";

/** Real device delivery runs through the Expo consumer, which enforces topic preferences. */
export async function dispatchAdminPush(input: {
  orgId: string;
  actorProfileId: string;
  audience?: "all" | "member" | "admin";
  role?: "all" | "member" | "admin";
  userIds?: string[];
  category?: string;
  data?: Record<string, unknown>;
  title: string;
  body: string;
}) {
  const audience = input.audience ?? input.role ?? "all";
  const category = input.category ?? "admin_broadcast";
  const data = { ...input.data, audience, sent_by: input.actorProfileId };
  const requested = input.userIds ? [...new Set(input.userIds)] : undefined;
  const recipients = await dbAdmin.query.profiles.findMany({
    columns: { id: true },
    where: and(
      eq(profiles.orgId, input.orgId),
      requested
        ? inArray(profiles.id, requested)
        : audience === "admin"
          ? inArray(profiles.role, ["admin", "super_admin"])
          : audience === "member"
            ? and(eq(profiles.role, "member"), inArray(profiles.status, ["active", "approved"]))
            : undefined,
    ),
  });
  if (requested && requested.length !== recipients.length) throw new InvalidNotificationRecipientError();
  if (!recipients.length) return { queued: true as const, recipientCount: 0 };
  await enqueue("push", {
    type: "push",
    orgId: input.orgId,
    userIds: recipients.map((row) => row.id),
    title: input.title,
    body: input.body,
    category,
    data,
    retryCount: 0,
  });
  await dbAdmin
    .insert(notificationLog)
    .values({
      orgId: input.orgId,
      userIds: recipients.map((row) => row.id),
      category,
      title: input.title,
      body: input.body,
      data,
      status: "queued",
    })
    .catch((error) => logError(error, { action: "adminPush.queuedAudit", extra: { orgId: input.orgId } }));
  return { queued: true as const, recipientCount: recipients.length };
}

export async function adminPushHistory(orgId: string, input: { limit?: number; offset?: number }) {
  const [notifications, totals] = await Promise.all([
    listNotifications(orgId, input),
    dbAdmin.select({ total: count() }).from(notificationLog).where(eq(notificationLog.orgId, orgId)),
  ]);
  return { notifications, total: totals[0]?.total ?? 0 };
}
