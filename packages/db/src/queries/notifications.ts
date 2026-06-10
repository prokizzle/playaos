import { and, desc, eq, type SQL } from "drizzle-orm";

import { db } from "../client";
import { notificationLog } from "../schema/schema";

type NotificationFilters = {
  /** Filter by notification category (e.g. "admin_broadcast"). */
  category?: string;
  /** Filter by delivery status (e.g. "pending", "sent", "failed"). */
  status?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/**
 * List notification log entries for an org, newest first. Optionally filtered
 * by category and/or status, with limit/offset pagination.
 */
export async function listNotifications(orgId: string, filters: NotificationFilters = {}) {
  const conditions: SQL[] = [eq(notificationLog.orgId, orgId)];

  if (filters.category !== undefined) conditions.push(eq(notificationLog.category, filters.category));
  if (filters.status !== undefined) conditions.push(eq(notificationLog.status, filters.status));

  return db.query.notificationLog.findMany({
    where: and(...conditions),
    orderBy: desc(notificationLog.createdAt),
    limit: filters.limit ?? 50,
    offset: filters.offset ?? 0,
  });
}

/** Get a single notification log entry by ID, scoped to the org. */
export async function getNotificationById(id: string, orgId: string) {
  return db.query.notificationLog.findFirst({
    where: and(eq(notificationLog.id, id), eq(notificationLog.orgId, orgId)),
  });
}

/** Create a notification log entry for an org. Returns the inserted row. */
export async function createNotification(input: {
  orgId: string;
  userIds: string[];
  category: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}) {
  const [row] = await db
    .insert(notificationLog)
    .values({
      orgId: input.orgId,
      userIds: input.userIds,
      category: input.category,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
    })
    .returning();

  if (!row) throw new Error("Failed to create notification");
  return row;
}
