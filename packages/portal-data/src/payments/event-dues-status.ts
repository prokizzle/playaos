import { dbAdmin } from "@playa-os/db/client";
import { eventUserPaymentStatus } from "@playa-os/db/schema/views";
import { and, asc, eq, type SQL } from "drizzle-orm";

export interface EventDuesStatusFilters {
  userId?: string;
  paymentStatus?: "unpaid" | "partial" | "paid";
  limit?: number;
  offset?: number;
}

/**
 * Per-participant dues balance for one event from `event_user_payment_status`, the event
 * counterpart of the annual `user_payment_status` read behind GET /dues. Ordered by user id so
 * offset pagination is stable. Finance data: callers authorize the reader, since dbAdmin bypasses RLS.
 */
export async function listEventDuesStatus(orgId: string, eventId: string, filters: EventDuesStatusFilters = {}) {
  const v = eventUserPaymentStatus;
  const conditions: SQL[] = [eq(v.orgId, orgId), eq(v.eventId, eventId)];
  if (filters.userId !== undefined) conditions.push(eq(v.userId, filters.userId));
  if (filters.paymentStatus !== undefined) conditions.push(eq(v.paymentStatus, filters.paymentStatus));
  const query = dbAdmin
    .select({
      userId: v.userId,
      eventId: v.eventId,
      paymentStatus: v.paymentStatus,
      amountOwed: v.amountOwed,
      amountPaid: v.amountPaid,
      balance: v.balance,
    })
    .from(v)
    .where(and(...conditions))
    .orderBy(asc(v.userId));
  if (filters.limit !== undefined) return query.limit(filters.limit).offset(filters.offset ?? 0);
  return query;
}
