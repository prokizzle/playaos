/**
 * One member's dues balance for a camp year, read from whichever ledger owns that year (ADR-132).
 *
 * The annual functions (`get_payment_status` and friends) count only `event_id IS NULL` rows
 * (playa-0i3qp.29). A year that maps to one event keeps its dues on event rows, so a caller that
 * reads by year must first resolve the year: one event reads `event_user_payment_status`, no event
 * reads the annual functions, and several events cannot be answered without an event id.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventUserPaymentStatus } from "@playa-os/db/schema/views";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, sql } from "drizzle-orm";

import { resolveEventScope } from "../org/event-scope";
import { getActiveYear } from "../queries/active-year";
import type { PaymentReadScope } from "./read-scope";

export type DuesPaymentStatus = "unpaid" | "partial" | "paid";

export interface MemberDuesBalance {
  year: number;
  eventId: string | null;
  paymentStatus: DuesPaymentStatus;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string;
}

/** A year-only dues read or write whose year matches more than one event. */
export class DuesEventRequiredError extends ValidationError {
  constructor(
    readonly year: number,
    readonly candidateEventIds: string[],
  ) {
    super(`${year} has more than one event. Choose the event to read or record dues for.`);
    this.name = "DuesEventRequiredError";
  }
}

/** Resolve a camp year to its dues ledger. Throws DuesEventRequiredError when several events match. */
export async function resolveDuesScope(orgId: string, year: number): Promise<PaymentReadScope> {
  const resolution = await resolveEventScope({ orgId, year });
  switch (resolution.status) {
    case "event":
      return { year, eventId: resolution.event.id };
    case "annual":
      return { year };
    case "event_required":
      throw new DuesEventRequiredError(
        year,
        resolution.candidates.map((candidate) => candidate.id),
      );
    default:
      // Year-only requests cannot produce the eventId outcomes; an out-of-range year is a caller bug.
      throw new ValidationError(`Cannot resolve dues for year ${year} (${resolution.status})`);
  }
}

type Reader = Pick<Tx, "execute" | "select">;

/**
 * The member's balance in `scope`. Undefined on the event path when the member has no
 * participation in that event (the event view lists participants only).
 */
export async function getMemberDuesBalance(
  orgId: string,
  userId: string,
  scope: PaymentReadScope,
  db: Reader = dbAdmin,
): Promise<MemberDuesBalance | undefined> {
  if (scope.eventId) {
    const v = eventUserPaymentStatus;
    const [row] = await db
      .select({
        paymentStatus: v.paymentStatus,
        amountOwed: v.amountOwed,
        amountPaid: v.amountPaid,
        balance: v.balance,
      })
      .from(v)
      .where(and(eq(v.orgId, orgId), eq(v.eventId, scope.eventId), eq(v.userId, userId)))
      .limit(1);
    if (!row) return undefined;
    return {
      year: scope.year,
      eventId: scope.eventId,
      paymentStatus: row.paymentStatus as DuesPaymentStatus,
      amountOwed: row.amountOwed,
      amountPaid: row.amountPaid,
      balance: row.balance ?? "0",
    };
  }

  const rows = await db.execute<{
    amountOwed: string | null;
    amountPaid: string | null;
    balance: string;
    paymentStatus: DuesPaymentStatus;
  }>(sql`
    SELECT
      amt.owed::text AS "amountOwed",
      amt.paid::text AS "amountPaid",
      (COALESCE(amt.owed, 0) - COALESCE(amt.paid, 0))::text AS "balance",
      public.get_payment_status(p.id, ${scope.year}::int) AS "paymentStatus"
    FROM public.profiles p
    CROSS JOIN LATERAL (
      SELECT public.get_amount_owed(p.id, ${scope.year}::int) AS owed,
             public.get_amount_paid(p.id, ${scope.year}::int) AS paid
    ) amt
    WHERE p.org_id = ${orgId}::uuid AND p.id = ${userId}::uuid
  `);
  const row = rows[0];
  if (!row) return undefined;
  return { year: scope.year, eventId: null, ...row };
}

/**
 * The member's balance for the org's configured active camp year, never the clock. Undefined when
 * no active year is configured or the member has no balance there; throws DuesEventRequiredError
 * when the active year matches several events.
 */
export async function getActiveYearDuesBalance(orgId: string, userId: string) {
  const active = await getActiveYear(orgId);
  if (!active) return undefined;
  return getMemberDuesBalance(orgId, userId, await resolveDuesScope(orgId, active.year));
}

/** True when the member is fully paid in `scope`. Used after a payment or refund write. */
export async function isDuesPaid(tx: Reader, orgId: string, userId: string, scope: PaymentReadScope) {
  const balance = await getMemberDuesBalance(orgId, userId, scope, tx);
  return balance?.paymentStatus === "paid";
}
