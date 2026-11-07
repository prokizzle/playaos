/**
 * One member's dues balance for a camp year, read from whichever ledger owns that year (ADR-132).
 *
 * The annual functions (`get_payment_status` and friends) count only `event_id IS NULL` rows
 * (playa-0i3qp.29). A year that maps to one event keeps its dues on event rows, so a caller that
 * reads by year must first resolve the year: one event reads `event_user_payment_status`, no event
 * reads the annual functions, and several events cannot be answered without an event id.
 */

import { resolveYearOnlyEvent, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventUserPaymentStatus } from "@playa-os/db/schema/views";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";

import { resolveEventScope } from "../org/event-scope";
import { findMainEvents } from "../participation/mirror";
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

/**
 * What the lifecycle reads run on. Payment and refund writers pass their transaction, so the whole
 * decision uses the one connection they already hold rather than a second one from the pool.
 */
type LifecycleReader = Pick<Tx, "select" | "query">;

/** Why a payment or refund leaves the member's org-wide profile status alone. */
export type ProfileLifecycleSkipReason = "no_active_year" | "ambiguous_current_event" | "not_current_ledger";

/**
 * Null when a payment or refund in `scope` may promote or demote the member's profile status;
 * otherwise why it may not.
 *
 * `profiles.status` is org-wide, and it follows the org's current dues ledger, the active camp
 * year's main event (see `currentLifecycleLedger`). Reconciliation on any other ledger (a side
 * event, a past event, or an earlier year) records the payment but must not change the status, or
 * refunding a 2025 payment would demote a member fully paid for 2026 (playa-0i3qp.11.3.16).
 *
 * Event status plays no part. Archiving makes an event read-only (ADR-132); it does not take it out
 * of its year. An archived event that is still the active year's main or only event stays the
 * current ledger, and refunds are reconciliation, so they keep the status consistent with it.
 */
export async function profileLifecycleSkipReason(
  orgId: string,
  scope: PaymentReadScope,
  db: LifecycleReader = dbAdmin,
): Promise<ProfileLifecycleSkipReason | null> {
  const active = await getActiveYear(orgId, db);
  if (!active) return "no_active_year";
  const current = await currentLifecycleLedger(db, orgId, active.year);
  if (current === "ambiguous") return "ambiguous_current_event";
  if (current.eventId) return scope.eventId === current.eventId ? null : "not_current_ledger";
  return !scope.eventId && scope.year === active.year ? null : "not_current_ledger";
}

/**
 * The ledger the profile lifecycle follows for the active year. The main event is the one
 * `legacy_camp_year_details` maps to the year, as for the annual mirror, so side events in the
 * same year never count. With no mapping, the year's only event is current, and a year with no
 * event uses its annual ledger. Several mappings, or several unmapped events, name no main event:
 * nothing changes the status until one is designated.
 */
async function currentLifecycleLedger(
  db: LifecycleReader,
  orgId: string,
  year: number,
): Promise<{ eventId: string | null } | "ambiguous"> {
  const mainEvents = await findMainEvents(db, orgId, year);
  if (mainEvents.length > 1) return "ambiguous";
  const [mainEvent] = mainEvents;
  if (mainEvent) return { eventId: mainEvent };
  const resolution = await resolveYearOnlyEvent(orgId, year, db);
  if (resolution.status === "matched") return { eventId: resolution.event.id };
  if (resolution.status === "missing") return { eventId: null };
  return "ambiguous";
}

/**
 * Whether the caller may apply the profile promote or demote it has already decided on. A skip is
 * logged as `payment_lifecycle_skipped`, so a member whose status did not follow a reconciliation
 * can be traced.
 */
export async function mayChangeProfileLifecycle(
  db: LifecycleReader,
  orgId: string,
  scope: PaymentReadScope,
  change: { action: string; memberId: string; to: "active" | "approved" },
): Promise<boolean> {
  const reason = await profileLifecycleSkipReason(orgId, scope, db);
  if (reason === null) return true;
  logInfo("payment_lifecycle_skipped", {
    action: change.action,
    extra: {
      event: "payment_lifecycle_skipped",
      reason,
      orgId,
      memberId: change.memberId,
      to: change.to,
      year: scope.year,
      eventId: scope.eventId ?? null,
    },
  });
  return false;
}
