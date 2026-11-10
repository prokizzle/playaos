import type { Tx } from "@playa-os/db";
import { sql } from "drizzle-orm";

import { lockOrgKeyShare } from "../participation/org-lock";
import { lockProfileForLifecycle } from "./dues-scope";

/** The ledger a refund acts on: an event's lines, or a year's annual lines. */
export type RefundLedger = { year: number; eventId?: string };

/**
 * The locks a refund takes before it reads or writes the member's ledger (playa-0i3qp.11.28):
 *
 *   1. the organization KEY SHARE: an admin member edit holds the org FOR UPDATE before it locks a
 *      profile, so the org comes first;
 *   2. the member's payment and dues rows in the ledger, FOR UPDATE in id order;
 *   3. the member's profile FOR NO KEY UPDATE (`lockProfileForLifecycle`).
 *
 * Payment before profile is the order of every other writer that reaches the lifecycle gate: a
 * Givebutter replay locks its payment row, then the gate locks the profile. A refund that locked the
 * profile first would deadlock with such a replay. Two refunds for one member's ledger serialize on
 * step 2, so the member is still demoted exactly once.
 *
 * Returns the member's status, or undefined when the member is not in the org.
 */
export async function lockMemberRefund(
  tx: Tx,
  orgId: string,
  memberId: string,
  ledger: RefundLedger,
): Promise<string | undefined> {
  await lockOrgKeyShare(tx, orgId);
  await tx.execute(sql`
    SELECT pay.id
    FROM payments pay
    INNER JOIN dues_payments dp ON dp.payment_id = pay.id
    WHERE dp.user_id = ${memberId}::uuid
      AND ${ledger.eventId ? sql`dp.event_id = ${ledger.eventId}::uuid` : sql`dp.year = ${ledger.year}::int AND dp.event_id IS NULL`}
      AND dp.org_id = ${orgId}::uuid
      AND pay.org_id = ${orgId}::uuid
    ORDER BY pay.id, dp.id
    FOR UPDATE
  `);
  return lockProfileForLifecycle(tx, orgId, memberId);
}
