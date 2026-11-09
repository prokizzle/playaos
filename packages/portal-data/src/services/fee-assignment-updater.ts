import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { discountsApplied, feeAssignments } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import type { FeeScope } from "./fee-scope";

/** Event discounts live in `discount_code_events` and are applied by the payments admin flow. */
export const EVENT_DISCOUNT_REFUSED = "Event discounts are applied separately";

/**
 * Tx-scoped fee assignment write — for callers that need it atomic with other writes in their own
 * transaction. An event scope writes the event row (`year` NULL) on the event conflict target; an
 * annual scope writes the scope year's row (ADR-132). The scope is required: nothing bills the
 * server clock's year.
 */
export async function applyUserFeeAssignment(
  tx: Tx,
  userId: string,
  feeTierId: string,
  discountCodeId: string | null,
  feeType: "base" | "addon",
  orgId: string,
  scope: FeeScope,
) {
  if (scope.eventId) {
    if (discountCodeId) throw new ValidationError(EVENT_DISCOUNT_REFUSED);
    await applyEventFeeAssignment(tx, { userId, feeTierId, feeType, orgId, eventId: scope.eventId });
    return;
  }
  if (scope.year === null) throw new ValidationError("Annual fee scope requires a year");
  const year = scope.year;

  await tx
    .insert(feeAssignments)
    .values({
      orgId,
      userId,
      year,
      feeTierId,
      feeType,
      assignedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [feeAssignments.orgId, feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
      targetWhere: isNull(feeAssignments.eventId),
      set: {
        feeTierId,
        assignedAt: new Date().toISOString(),
      },
      setWhere: eq(feeAssignments.orgId, orgId),
    });

  if (!discountCodeId) {
    return;
  }

  const inserted = await tx
    .insert(discountsApplied)
    .values({
      orgId,
      userId,
      discountCodeId,
      year,
      appliedAt: new Date().toISOString(),
    })
    .onConflictDoNothing({
      target: [discountsApplied.orgId, discountsApplied.userId, discountsApplied.year, discountsApplied.discountCodeId],
      where: isNull(discountsApplied.eventId),
    })
    .returning({ id: discountsApplied.id });

  if (inserted.length > 0) {
    await tx.execute(
      sql`UPDATE discount_codes SET current_uses = current_uses + 1 WHERE id = ${discountCodeId} AND org_id = ${orgId}`,
    );
  }
}

/** The event row: `event_id` set, `year` NULL, on `(org_id, event_id, user_id, fee_type) WHERE event_id IS NOT NULL`. */
async function applyEventFeeAssignment(
  tx: Tx,
  input: { userId: string; feeTierId: string; feeType: "base" | "addon"; orgId: string; eventId: string },
) {
  await tx
    .insert(feeAssignments)
    .values({
      orgId: input.orgId,
      userId: input.userId,
      eventId: input.eventId,
      year: null,
      feeTierId: input.feeTierId,
      feeType: input.feeType,
      assignedAt: new Date().toISOString(),
    })
    .onConflictDoUpdate({
      target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
      targetWhere: isNotNull(feeAssignments.eventId),
      set: { feeTierId: input.feeTierId, assignedAt: new Date().toISOString() },
      setWhere: eq(feeAssignments.orgId, input.orgId),
    });
}

/**
 * The member's event fee row, written only when the member has none for that event and fee type.
 * Returns the tier the row holds afterwards: `feeTierId`, or the tier another writer committed
 * first. A caller that checked for a conflicting row before its write compares the result, so a
 * row committed after that check is refused instead of overwritten.
 *
 * Under READ COMMITTED the insert waits for a concurrent insert of the same key, then does nothing
 * if that one committed; the re-read is a new statement and sees it.
 */
export async function insertEventFeeAssignmentIfAbsent(
  tx: Tx,
  input: { userId: string; feeTierId: string; feeType: "base" | "addon"; orgId: string; eventId: string },
): Promise<string | undefined> {
  await tx
    .insert(feeAssignments)
    .values({
      orgId: input.orgId,
      userId: input.userId,
      eventId: input.eventId,
      year: null,
      feeTierId: input.feeTierId,
      feeType: input.feeType,
      assignedAt: new Date().toISOString(),
    })
    .onConflictDoNothing({
      target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
      where: isNotNull(feeAssignments.eventId),
    });
  const [row] = await tx
    .select({ feeTierId: feeAssignments.feeTierId })
    .from(feeAssignments)
    .where(
      and(
        eq(feeAssignments.orgId, input.orgId),
        eq(feeAssignments.eventId, input.eventId),
        eq(feeAssignments.userId, input.userId),
        eq(feeAssignments.feeType, input.feeType),
      ),
    )
    .limit(1);
  return row?.feeTierId;
}

/** `applyUserFeeAssignment` in its own transaction, in `options.scope`. */
export async function updateUserFees(
  userId: string,
  feeTierId: string,
  discountCodeId: string | null,
  feeType: "base" | "addon",
  options: { orgId: string; scope: FeeScope },
) {
  await dbAdmin.transaction((tx) =>
    applyUserFeeAssignment(tx, userId, feeTierId, discountCodeId, feeType, options.orgId, options.scope),
  );
}
