import { and, arrayContains, desc, eq, inArray, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { notificationLog, profiles } from "../schema/schema";

type NotificationFilters = {
  /** Filter by notification category (e.g. "admin_broadcast"). */
  category?: string;
  /** Filter by delivery status (e.g. "pending", "sent", "failed"). */
  status?: string;
  /** Only entries addressed to this profile id (PLA-1195). */
  recipientId?: string;
  /** Only entries recorded for this canonical event, read from `data.eventId` (playa-0i3qp.11.4.10). */
  eventId?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/**
 * List notification log entries for an org, newest first. Optionally filtered
 * by category, status, recipient and/or event, with limit/offset pagination.
 */
export async function listNotifications(orgId: string, filters: NotificationFilters = {}) {
  const conditions: SQL[] = [eq(notificationLog.orgId, orgId)];

  if (filters.category !== undefined) conditions.push(eq(notificationLog.category, filters.category));
  if (filters.status !== undefined) conditions.push(eq(notificationLog.status, filters.status));
  if (filters.recipientId !== undefined) conditions.push(arrayContains(notificationLog.userIds, [filters.recipientId]));
  if (filters.eventId !== undefined) conditions.push(sql`${notificationLog.data}->>'eventId' = ${filters.eventId}`);

  return dbAdmin.query.notificationLog.findMany({
    where: and(...conditions),
    orderBy: desc(notificationLog.createdAt),
    limit: filters.limit ?? 50,
    offset: filters.offset ?? 0,
  });
}

/** Get a single notification log entry by ID, scoped to the org. */
export async function getNotificationById(id: string, orgId: string) {
  return dbAdmin.query.notificationLog.findFirst({
    where: and(eq(notificationLog.id, id), eq(notificationLog.orgId, orgId)),
  });
}

/** Thrown by {@link createNotification} when a recipient is not in the org. */
export class InvalidNotificationRecipientError extends Error {
  code = "INVALID_RECIPIENT" as const;
  constructor(message = "One or more recipients do not belong to this org") {
    super(message);
    this.name = "InvalidNotificationRecipientError";
  }
}

/**
 * Create a notification log entry for an org. Returns the inserted row.
 *
 * Validates every `userIds` recipient is a profile in the org (the column
 * FK-references `profiles.id` without an org guard, so a cross-org id would
 * otherwise be recorded against the caller's org — PLA-764). Writes inside a
 * transaction so the recipient check and insert are atomic.
 */
export async function createNotification(input: {
  orgId: string;
  userIds: string[];
  category: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}) {
  return dbAdmin.transaction(async (tx) => {
    const uniqueUserIds = Array.from(new Set(input.userIds));
    if (uniqueUserIds.length > 0) {
      const owned = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(inArray(profiles.id, uniqueUserIds), eq(profiles.orgId, input.orgId)));
      if (owned.length !== uniqueUserIds.length) {
        throw new InvalidNotificationRecipientError();
      }
    }

    const [row] = await tx
      .insert(notificationLog)
      .values({
        orgId: input.orgId,
        userIds: input.userIds,
        category: input.category,
        title: input.title,
        body: input.body,
        // Store null when omitted to match the nullable API response schema.
        data: input.data ?? null,
      })
      .returning();

    if (!row) throw new Error("Failed to create notification");
    return row;
  });
}
