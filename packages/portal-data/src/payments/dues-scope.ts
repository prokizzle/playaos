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
import { profiles } from "@playa-os/db/schema/profiles";
import { eventUserPaymentStatus } from "@playa-os/db/schema/views";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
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

/**
 * What the lifecycle reads run on. Payment and refund writers pass their transaction, so the whole
 * decision uses the one connection they already hold rather than a second one from the pool.
 */
type LifecycleReader = Pick<Tx, "select" | "query" | "execute">;

/** Why a payment or refund leaves the member's org-wide profile status alone. */
export type ProfileLifecycleSkipReason = "no_active_year" | "not_current_ledger";

/**
 * The ledgers that drive the profile lifecycle for `year`: every event the year-only resolver
 * places in that year, plus the year's annual ledger. An event with no year of its own is never
 * one of them.
 */
export async function activeYearLedgers(
  orgId: string,
  year: number,
  db: LifecycleReader = dbAdmin,
): Promise<{ year: number; eventIds: string[] }> {
  const resolution = await resolveYearOnlyEvent(orgId, year, db);
  if (resolution.status === "matched") return { year, eventIds: [resolution.event.id] };
  if (resolution.status === "ambiguous") return { year, eventIds: resolution.candidates.map((c) => c.id) };
  return { year, eventIds: [] };
}

/**
 * Null when a payment or refund in `scope` may promote or demote the member's profile status;
 * otherwise why it may not.
 *
 * `profiles.status` is org membership. It follows every base-dues ledger of the org's active camp
 * year: each of that year's events, and the year's annual ledger (playa-0i3qp.11.28). A ledger of
 * an earlier year, or an event outside the active year, records the payment but never changes the
 * status, or refunding a 2025 payment would demote a member fully paid for 2026
 * (playa-0i3qp.11.3.16).
 *
 * Event status plays no part. Archiving makes an event read-only (ADR-132); it does not take it out
 * of its year, and refunds are reconciliation, so an archived event of the active year still counts.
 */
export async function profileLifecycleSkipReason(
  orgId: string,
  scope: PaymentReadScope,
  db: LifecycleReader = dbAdmin,
): Promise<ProfileLifecycleSkipReason | null> {
  return (await lifecycleLedgers(orgId, scope, db)).reason;
}

async function lifecycleLedgers(
  orgId: string,
  scope: PaymentReadScope,
  db: LifecycleReader,
): Promise<
  | { reason: ProfileLifecycleSkipReason; ledgers?: undefined }
  | { reason: null; ledgers: { year: number; eventIds: string[] } }
> {
  const active = await getActiveYear(orgId, db);
  if (!active) return { reason: "no_active_year" };
  if (!scope.eventId)
    return scope.year === active.year
      ? { reason: null, ledgers: await activeYearLedgers(orgId, active.year, db) }
      : { reason: "not_current_ledger" };
  const ledgers = await activeYearLedgers(orgId, active.year, db);
  return ledgers.eventIds.includes(scope.eventId) ? { reason: null, ledgers } : { reason: "not_current_ledger" };
}

/**
 * True when any active-year ledger shows the member fully paid: an event of `ledgers` where the
 * member's participation is confirmed and its balance is paid, or the year's annual ledger. Both
 * statuses net refunds, so a refunded payment no longer counts. (`has_paid_base_dues` does not: a
 * refund line keeps a base-dues type.)
 */
export async function hasAnyPaidActiveYearLedger(
  db: Pick<Tx, "execute">,
  orgId: string,
  profileId: string,
  ledgers: { year: number; eventIds: string[] },
): Promise<boolean> {
  const paidEvent =
    ledgers.eventIds.length === 0
      ? sql`false`
      : sql`EXISTS (
          SELECT 1 FROM public.event_user_payment_status s
          WHERE s.org_id = ${orgId}::uuid
            AND s.user_id = ${profileId}::uuid
            AND s.event_id IN (${sql.join(
              ledgers.eventIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )})
            AND s.participation_status = 'confirmed'
            AND s.payment_status = 'paid'
        )`;
  const rows = await db.execute<{ paid: boolean }>(sql`
    SELECT (${paidEvent} OR public.get_payment_status(${profileId}::uuid, ${ledgers.year}::int) = 'paid') AS paid
  `);
  return rows[0]?.paid === true;
}

/** A promote or demote a payment or refund writer asks the lifecycle gate for. */
export interface ProfileLifecycleChange {
  action: string;
  memberId: string;
  to: "active" | "approved";
}

/**
 * The one profile-lifecycle gate for dues writers: manual payment, refund and Givebutter ticket
 * activation (playa-0i3qp.11.28). It locks the member's profile FOR NO KEY UPDATE, then reads the
 * active-year ledgers, so two writers for one member serialize and the second reads the first's
 * committed ledger rows. Writers that also insert ledger rows may take the same lock
 * ({@link lockProfileForLifecycle}) before them; the re-lock here is then a no-op.
 *
 * Promotes approved → active when the scope is an active-year ledger, the member's participation in
 * an event scope is confirmed, and any active-year ledger is paid. Demotes active → approved only
 * when no active-year ledger is paid any more. Returns true when the status changed. A skip for the
 * ledger's scope is logged as `payment_lifecycle_skipped`.
 */
export async function applyProfileLifecycle(
  tx: Tx,
  orgId: string,
  scope: PaymentReadScope,
  change: ProfileLifecycleChange,
): Promise<boolean> {
  const status = await lockProfileForLifecycle(tx, orgId, change.memberId);
  const from = change.to === "active" ? "approved" : "active";
  if (status !== from) return false;
  const decision = await lifecycleLedgers(orgId, scope, tx);
  if (decision.reason !== null) {
    logLifecycleSkip(orgId, scope, change, decision.reason);
    return false;
  }
  if (
    change.to === "active" &&
    scope.eventId &&
    !(await hasConfirmedParticipation(tx, orgId, scope.eventId, change.memberId))
  )
    return false;
  const paid = await hasAnyPaidActiveYearLedger(tx, orgId, change.memberId, decision.ledgers);
  if (paid !== (change.to === "active")) return false;
  const updated = await tx
    .update(profiles)
    .set(
      change.to === "active"
        ? {
            status: "active",
            role: sql`CASE WHEN ${profiles.role} = 'applicant' THEN 'member' ELSE ${profiles.role} END`,
          }
        : { status: "approved" },
    )
    .where(and(eq(profiles.id, change.memberId), eq(profiles.orgId, orgId), eq(profiles.status, from)))
    .returning({ id: profiles.id });
  return updated.length > 0;
}

/**
 * Lock the member's profile FOR NO KEY UPDATE and return its status (undefined when not in the org).
 *
 * NO KEY UPDATE, not FOR UPDATE: a payment, dues or refund line references the profile, and its
 * insert takes a KEY SHARE on the row. KEY SHARE conflicts with FOR UPDATE but not with NO KEY
 * UPDATE. So two Givebutter deliveries that each insert lines for one attendee and then reach the
 * gate do not deadlock upgrading their locks, and the gates still serialize with each other. The
 * status update needs no stronger lock: `status` is not a key column.
 */
export async function lockProfileForLifecycle(
  tx: Pick<Tx, "select">,
  orgId: string,
  profileId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .for("no key update");
  return row?.status ?? undefined;
}

async function hasConfirmedParticipation(tx: Pick<Tx, "execute">, orgId: string, eventId: string, profileId: string) {
  const rows = await tx.execute<{ ok: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.event_participations ep
      WHERE ep.org_id = ${orgId}::uuid AND ep.event_id = ${eventId}::uuid
        AND ep.profile_id = ${profileId}::uuid AND ep.status = 'confirmed'
    ) AS ok
  `);
  return rows[0]?.ok === true;
}

function logLifecycleSkip(
  orgId: string,
  scope: PaymentReadScope,
  change: ProfileLifecycleChange,
  reason: ProfileLifecycleSkipReason,
) {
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
}
