import { and, desc, eq, isNull } from "drizzle-orm";

import { dbAdmin } from "../client";
import { checkinLog } from "../schema/org-content";

type CheckinFilters = {
  /** Filter to a specific member. */
  userId?: string;
  /** Only return members currently checked in (no checkedOutAt). */
  activeOnly?: boolean;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List check-in log entries with optional filters, scoped to org. */
export async function listCheckins(orgId: string, filters: CheckinFilters = {}) {
  const conditions = [eq(checkinLog.orgId, orgId)];
  if (filters.userId !== undefined) conditions.push(eq(checkinLog.userId, filters.userId));
  if (filters.activeOnly) conditions.push(isNull(checkinLog.checkedOutAt));

  return dbAdmin.query.checkinLog.findMany({
    where: and(...conditions),
    orderBy: [desc(checkinLog.checkedInAt), checkinLog.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** Get a single check-in log entry by ID, scoped to org. */
export async function getCheckinById(id: string, orgId: string) {
  return dbAdmin.query.checkinLog.findFirst({
    where: and(eq(checkinLog.id, id), eq(checkinLog.orgId, orgId)),
  });
}

/** Check a member in. Returns the created log row. */
export async function checkInMember(input: { orgId: string; userId: string; type?: string; notes?: string }) {
  const [row] = await dbAdmin
    .insert(checkinLog)
    .values({ orgId: input.orgId, userId: input.userId, type: input.type ?? null, notes: input.notes ?? null })
    .returning();
  if (!row) throw new Error("Failed to check in member");
  return row;
}

/**
 * Check a member out, scoped to org. Returns the updated row, or undefined
 * if no matching (still-checked-in) log entry exists in the org.
 */
export async function checkOutMember(id: string, orgId: string) {
  const [row] = await dbAdmin
    .update(checkinLog)
    .set({ checkedOutAt: new Date().toISOString() })
    .where(and(eq(checkinLog.id, id), eq(checkinLog.orgId, orgId), isNull(checkinLog.checkedOutAt)))
    .returning();
  return row;
}
