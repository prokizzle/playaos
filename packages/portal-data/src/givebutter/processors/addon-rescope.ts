import type { Tx } from "@playa-os/db";
import { addOns, duesPayments, memberAddOns, payments } from "@playa-os/db/schema";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, type SQL, sql } from "drizzle-orm";

/** Where a replayed payment now attributes: an event, an annual year, or nothing (unresolved). */
export type AddOnCreditScope = { eventId: string } | { eventId: null; year: number } | null;

/**
 * A credit outside `scope`. Unresolved keeps nothing; an event keeps its own rows; an annual year
 * keeps event-less rows of that year.
 */
function outsideScope(scope: AddOnCreditScope): SQL | undefined {
  if (scope === null) return undefined;
  if (scope.eventId !== null) return sql`${memberAddOns.eventId} is distinct from ${scope.eventId}`;
  return or(isNotNull(memberAddOns.eventId), sql`${memberAddOns.year} is distinct from ${scope.year}`);
}

/**
 * Serialize Givebutter add-on credit writes per member (#2407 review). Two replays that swap one
 * reusable add-on between events (A to B and B to A) each delete their old credit and then upsert
 * onto the row the other just deleted, which waits on the other's uncommitted delete: a deadlock.
 * A transaction advisory lock per member, taken in sorted id order after the payment row and
 * before any add-on row, makes two writers for one member run one after the other.
 */
async function lockMemberAddOnCredits(tx: Pick<Tx, "execute">, orgId: string, memberIds: (string | null)[]) {
  const sorted = [...new Set(memberIds.filter((id): id is string => id !== null))].sort();
  for (const memberId of sorted) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`member-add-ons:${orgId}:${memberId}`}))`);
  }
}

/** One revoked credit, for the `addon_credit_revoked` warning the caller emits after commit. */
export interface RevokedAddOnCredit {
  orgId: string;
  memberAddOnId: string;
  userId: string;
  addOnId: string;
  oldScope: { eventId: string | null; year: number | null };
  newScope: "unresolved" | { eventId: string } | { year: number };
  revoke: "deleted" | "unlinked" | "relinked";
  transactionRef: string;
}

/**
 * Emit one structured warning per revoked credit, as no audit table covers member add-ons. Call
 * it only after the payment transaction commits: a rollback restores the credits, and a warning
 * already logged would then be a false record (#2407 review).
 */
export function logRevokedAddOnCredits(revoked: readonly RevokedAddOnCredit[]): void {
  for (const credit of revoked) {
    logWarning("Givebutter replay revoked an add-on credit outside the payment's new scope", {
      action: "givebutter/process-payment",
      extra: { event: "addon_credit_revoked", ...credit },
    });
  }
}

interface StaleCredit {
  id: string;
  memberId: string;
  addOnId: string;
  eventId: string | null;
  year: number | null;
}

/**
 * Another succeeded Givebutter payment that still pays for `row` in its scope (#2407 review). The
 * credit upsert is keyed on (member, add-on, scope), so two payments for one add-on share a row
 * stamped with the latest; rescoping that payment must hand the row back to the other one, not
 * delete it. A matching dues line is a line item named by the add-on's `external_ref`, the same
 * match the credit upsert uses, paid by the credit's owner.
 *
 * The other payment's row is taken FOR SHARE NOWAIT, so a concurrent refund of it cannot commit
 * between this read and the relink: the refund then waits and reverses the relinked row. NOWAIT,
 * because waiting on another payment while holding this one could deadlock; a busy row throws,
 * and the webhook is retried.
 */
async function coveringTransaction(
  tx: Pick<Tx, "select">,
  orgId: string,
  transactionRef: string,
  row: StaleCredit,
): Promise<string | null> {
  const [other] = await tx
    .select({ transactionId: payments.givebutterTransactionId })
    .from(duesPayments)
    .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, duesPayments.orgId)))
    .innerJoin(addOns, and(eq(addOns.id, row.addOnId), eq(addOns.orgId, duesPayments.orgId)))
    .where(
      and(
        eq(duesPayments.orgId, orgId),
        eq(duesPayments.description, addOns.externalRef),
        eq(duesPayments.refunded, false),
        // The payer, never the attendee: a ticket line's user_id is its attendee while credits go
        // only to the payment's payer, which processGivebutterPayment stamps as paid_by_user_id.
        eq(duesPayments.paidByUserId, row.memberId),
        row.eventId !== null
          ? eq(duesPayments.eventId, row.eventId)
          : and(isNull(duesPayments.eventId), sql`${duesPayments.year} is not distinct from ${row.year}`),
        eq(payments.paymentStatus, "succeeded"),
        isNull(payments.refundedAt),
        isNotNull(payments.givebutterTransactionId),
        ne(payments.givebutterTransactionId, transactionRef),
      ),
    )
    .orderBy(desc(payments.paymentDate), payments.id)
    .limit(1)
    .for("share", { of: payments, noWait: true });
  return other?.transactionId ?? null;
}

/**
 * A Givebutter replay whose attribution changed or became unresolved rescopes its dues lines; this
 * takes back the add-on credits the same payment granted in the old scope (playa-0i3qp.11.9). The
 * caller then re-credits the new scope. Only this transaction's purchased credits are touched, so
 * another payment's credit and a refunded row stay as they are, and a second replay finds nothing.
 *
 * - A webhook-sourced row that another succeeded payment still pays for in that scope is relinked
 *   to that payment, so its credit and a later refund of it still work.
 * - Any other webhook-sourced row exists only because this payment credited it: deleted.
 * - Any other row (an admin attestation the credit upsert later stamped) keeps its status and
 *   loses only the payment link.
 *
 * Runs on the processor's tx after `lockPaymentRow` and the dues rescope. It takes the member
 * add-on locks (old owners and the payer, sorted), then this payment's rows FOR UPDATE in id
 * order: payment before add-ons, the Givebutter refund's order
 * (context/knowledge/patterns/event-row-lock-order.md). The member locks stay held for the new
 * credit's upsert. It returns what it revoked; the caller logs it with `logRevokedAddOnCredits`
 * once the transaction has committed.
 */
export async function revokeRescopedAddOnCredits(
  tx: Pick<Tx, "select" | "delete" | "update" | "execute">,
  input: { orgId: string; transactionRef: string; payerId: string | null; scope: AddOnCreditScope },
): Promise<RevokedAddOnCredit[]> {
  const { orgId, transactionRef, payerId, scope } = input;
  // Unlocked read of who holds this payment's credits: only this payment's processors (serialized
  // by the Givebutter transaction lock) stamp its ref, so the set cannot change under us.
  const owners = await tx
    .select({ memberId: memberAddOns.memberId })
    .from(memberAddOns)
    .where(and(eq(memberAddOns.orgId, orgId), eq(memberAddOns.externalTransactionRef, transactionRef)));
  await lockMemberAddOnCredits(tx, orgId, [...owners.map((row) => row.memberId), payerId]);

  const stale = await tx
    .select({
      id: memberAddOns.id,
      memberId: memberAddOns.memberId,
      addOnId: memberAddOns.addOnId,
      eventId: memberAddOns.eventId,
      year: memberAddOns.year,
      source: memberAddOns.source,
    })
    .from(memberAddOns)
    .where(
      and(
        eq(memberAddOns.orgId, orgId),
        eq(memberAddOns.externalTransactionRef, transactionRef),
        eq(memberAddOns.status, "purchased"),
        outsideScope(scope),
      ),
    )
    .orderBy(memberAddOns.id)
    .for("update");
  if (stale.length === 0) return [];

  const revokes = new Map<string, "deleted" | "unlinked" | "relinked">();
  const credited: string[] = [];
  const now = new Date().toISOString();
  for (const row of stale) {
    if (row.source !== "webhook") continue;
    const other = await coveringTransaction(tx, orgId, transactionRef, row);
    if (other === null) {
      credited.push(row.id);
      revokes.set(row.id, "deleted");
      continue;
    }
    await tx
      .update(memberAddOns)
      .set({ externalTransactionRef: other, updatedAt: now })
      .where(and(eq(memberAddOns.orgId, orgId), eq(memberAddOns.id, row.id)));
    revokes.set(row.id, "relinked");
  }
  const attested = stale.filter((row) => row.source !== "webhook").map((row) => row.id);
  if (credited.length > 0) {
    await tx.delete(memberAddOns).where(and(eq(memberAddOns.orgId, orgId), inArray(memberAddOns.id, credited)));
  }
  if (attested.length > 0) {
    await tx
      .update(memberAddOns)
      .set({ externalTransactionRef: null, updatedAt: now })
      .where(
        and(eq(memberAddOns.orgId, orgId), inArray(memberAddOns.id, attested), ne(memberAddOns.source, "webhook")),
      );
  }

  const newScope: RevokedAddOnCredit["newScope"] =
    scope === null ? "unresolved" : scope.eventId !== null ? { eventId: scope.eventId } : { year: scope.year };
  return stale.map((row) => ({
    orgId,
    memberAddOnId: row.id,
    userId: row.memberId,
    addOnId: row.addOnId,
    oldScope: { eventId: row.eventId, year: row.year },
    newScope,
    revoke: revokes.get(row.id) ?? "unlinked",
    transactionRef,
  }));
}
