/**
 * Succeeded-payment lookups (PLA-813, parity with waffles-admin #328).
 *
 * Reusable primitives for "has this member completed a payment?" checks, used by the
 * scholarship mark-used gate (PLA-814) and other precondition checks. The throwing
 * variants surface query failures to the caller; the `try*` wrapper degrades gracefully
 * for read paths that prefer a "couldn't verify" banner over a hard failure.
 *
 * payment_status is constrained to ('pending','succeeded','failed','refunded') — see the
 * payments_payment_status_check constraint in the schema. Every query is scoped by orgId
 * (payments is tenant-scoped).
 */

import type { dbAdmin as DbType } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

type Db = typeof DbType;

/** Shown when a member has no completed payment yet (a real precondition miss). */
export const NO_SUCCEEDED_PAYMENT_MESSAGE =
  "This member has no completed payment yet, so they can't be marked as having used a scholarship.";

/** Shown when the payment lookup itself failed (infrastructure issue) — encourage a retry. */
export const PAYMENT_LOOKUP_DEGRADED_MESSAGE =
  "We couldn't verify payment status right now. Please try again in a moment.";

/** Whether `userId` has at least one succeeded payment in `orgId`. Throws on query error. */
export async function hasSucceededPayment(db: Db, userId: string, orgId: string): Promise<boolean> {
  const rows = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.userId, userId), eq(payments.orgId, orgId), eq(payments.paymentStatus, "succeeded")))
    .limit(1);
  return rows.length > 0;
}

/**
 * The subset of `userIds` that have a succeeded payment in `orgId`, as a Set. Throws on
 * query error. Returns an empty Set without querying when `userIds` is empty.
 */
export async function usersWithSucceededPayment(db: Db, userIds: string[], orgId: string): Promise<Set<string>> {
  if (userIds.length === 0) return new Set<string>();
  const rows = await db
    .select({ userId: payments.userId })
    .from(payments)
    .where(and(inArray(payments.userId, userIds), eq(payments.orgId, orgId), eq(payments.paymentStatus, "succeeded")));

  const result = new Set<string>();
  for (const row of rows) {
    if (row.userId) result.add(row.userId);
  }
  return result;
}

export interface SucceededPaymentLookup {
  users: Set<string>;
  errorMessage: string | null;
  error: unknown;
}

/**
 * Graceful-degradation wrapper around {@link usersWithSucceededPayment}: never throws —
 * on failure it returns an empty Set plus a user-facing message so callers can render a
 * "couldn't verify" banner instead of crashing the page.
 */
export async function tryUsersWithSucceededPayment(
  db: Db,
  userIds: string[],
  orgId: string,
): Promise<SucceededPaymentLookup> {
  try {
    const users = await usersWithSucceededPayment(db, userIds, orgId);
    return { users, errorMessage: null, error: null };
  } catch (error) {
    // Degrade gracefully for the caller, but log so ops can diagnose why the lookup failed.
    logError(error, { action: "payments.tryUsersWithSucceededPayment", extra: { orgId, userCount: userIds.length } });
    return { users: new Set<string>(), errorMessage: PAYMENT_LOOKUP_DEGRADED_MESSAGE, error };
  }
}
