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
  await lockMemberRefundLedger(tx, orgId, memberId, ledger);
  return lockRefundProfiles(tx, orgId, memberId, []);
}

/** Steps 1 and 2 of `lockMemberRefund`: the organization, then the member's ledger rows. */
export async function lockMemberRefundLedger(tx: Tx, orgId: string, memberId: string, ledger: RefundLedger) {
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
}

/**
 * Step 3, widened to the other profiles the refund's rows reference (playa-0i3qp.11.78): the member
 * FOR NO KEY UPDATE, each other profile KEY SHARE (what the payments_user_id_fkey check takes), one
 * at a time in id order. A manual payment locks its payer and recipient FOR UPDATE in id order, so a
 * void that held the member and then waited on the payer's key share would deadlock with it whenever
 * the payer sorts first.
 *
 * Returns the member's status, or undefined when the member is not in the org.
 */
export async function lockRefundProfiles(
  tx: Tx,
  orgId: string,
  memberId: string,
  otherProfileIds: readonly string[],
): Promise<string | undefined> {
  const ids = [...new Set([memberId, ...otherProfileIds])].sort();
  let memberStatus: string | undefined;
  for (const id of ids) {
    if (id === memberId) {
      memberStatus = await lockProfileForLifecycle(tx, orgId, memberId);
    } else {
      await tx.execute(sql`
        SELECT id FROM profiles WHERE id = ${id}::uuid AND org_id = ${orgId}::uuid FOR KEY SHARE
      `);
    }
  }
  return memberStatus;
}
