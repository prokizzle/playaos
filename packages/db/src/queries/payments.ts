import { and, asc, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import type { duesType } from "../schema/enums";
import {
  duesPayments,
  duesSummary,
  eventDuesSummary,
  eventMemberDuesStatus,
  eventUserPaymentStatus,
  feeAssignments,
  memberDuesStatus,
  payments,
  profiles,
  userPaymentStatus,
} from "../schema/schema";

export type DuesTypeValue = (typeof duesType.enumValues)[number];

type PaymentFilters = {
  userId?: string;
  paymentMethod?: string;
};

/**
 * The `payments` table has no literal `type` column. We derive a coarse
 * ledger type from whether the row is tied to a dues collection:
 * `duesCollectionId` set → "dues", otherwise → "payment". RV-fee / donation
 * granularity lives on `dues_payments` line items (`duesType`/`category`) and
 * is deferred from this consolidated ledger.
 */
export type PaymentLedgerType = "dues" | "payment";

type PaymentLedgerFilters = {
  type?: PaymentLedgerType;
  memberId?: string;
  /** Inclusive lower bound on the effective timestamp (ISO timestamp). */
  from?: string;
  /** Inclusive upper bound on the effective timestamp (ISO timestamp). */
  to?: string;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/**
 * List the consolidated payment ledger for an org, newest first. Read-only.
 * Filters (all optional, combinable): ledger `type`, `memberId`, and an
 * effective-timestamp range (`from`/`to`). Always scoped to `orgId`.
 *
 * The effective timestamp is `coalesce(paymentDate, createdAt)` — matching the
 * API serializer's `timestamp` semantics — so rows with a null `paymentDate`
 * still sort and filter by their `createdAt`.
 */
export async function listPaymentLedger(orgId: string, filters: PaymentLedgerFilters = {}) {
  const effectiveTimestamp = sql`coalesce(${payments.paymentDate}, ${payments.createdAt})`;
  const conditions: SQL[] = [eq(payments.orgId, orgId)];

  if (filters.memberId) conditions.push(eq(payments.userId, filters.memberId));
  if (filters.type === "dues") conditions.push(sql`${payments.duesCollectionId} is not null`);
  if (filters.type === "payment") conditions.push(sql`${payments.duesCollectionId} is null`);
  if (filters.from) conditions.push(sql`${effectiveTimestamp} >= ${filters.from}`);
  if (filters.to) conditions.push(sql`${effectiveTimestamp} <= ${filters.to}`);

  return dbAdmin.query.payments.findMany({
    where: and(...conditions),
    orderBy: sql`${effectiveTimestamp} desc`,
    limit: filters.limit ?? 50,
    offset: filters.offset ?? 0,
  });
}

type FeeAssignmentFilters = {
  userId?: string;
  year?: number;
  feeTierId?: string;
};

/**
 * Get a payment by ID.
 */
export async function getPaymentById(id: string, orgId: string) {
  return dbAdmin.query.payments.findFirst({
    where: and(eq(payments.id, id), eq(payments.orgId, orgId)),
  });
}

/**
 * List payments with optional filters.
 */
export async function listPayments(orgId: string, filters: PaymentFilters = {}) {
  const conditions: SQL[] = [eq(payments.orgId, orgId)];

  if (filters.userId) {
    conditions.push(eq(payments.userId, filters.userId));
  }
  if (filters.paymentMethod) {
    conditions.push(eq(payments.paymentMethod, filters.paymentMethod));
  }

  return dbAdmin.query.payments.findMany({
    where: and(...conditions),
  });
}

/**
 * Get a payment by ID via the RLS client. The org boundary is enforced
 * by Postgres RLS, so cross-org lookups return `undefined`.
 */
export async function getPaymentByIdRls(id: string, ctx: { supabaseUserId: string; orgId: string }) {
  return dbRls.rls(buildRlsToken(ctx), (tx) =>
    tx.query.payments.findFirst({
      where: eq(payments.id, id),
    }),
  );
}

/**
 * List payments with optional filters via the RLS client. The org
 * boundary is enforced by Postgres RLS, so only the caller's org's
 * rows are returned.
 */
export async function listPaymentsRls(ctx: { supabaseUserId: string; orgId: string }, filters: PaymentFilters = {}) {
  const conditions: SQL[] = [];
  if (filters.userId) conditions.push(eq(payments.userId, filters.userId));
  if (filters.paymentMethod) conditions.push(eq(payments.paymentMethod, filters.paymentMethod));

  return dbRls.rls(buildRlsToken(ctx), (tx) =>
    tx.query.payments.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
    }),
  );
}

/**
 * Get total payments for a user.
 * Returns payment rows with amounts; sum client-side.
 */
export async function sumPaymentsForUser(userId: string, orgId: string) {
  return dbAdmin.query.payments.findMany({
    columns: { amount: true },
    where: and(eq(payments.userId, userId), eq(payments.orgId, orgId)),
  });
}

/**
 * Get fee assignment for a user in a given year.
 */
export async function getFeeAssignment(userId: string, year: number, orgId: string) {
  return dbAdmin.query.feeAssignments.findFirst({
    where: and(eq(feeAssignments.userId, userId), eq(feeAssignments.year, year), eq(feeAssignments.orgId, orgId)),
    with: {
      feeTier: true,
    },
  });
}

/**
 * List fee assignments with optional filters.
 */
export async function listFeeAssignments(orgId: string, filters: FeeAssignmentFilters = {}) {
  const conditions: SQL[] = [eq(feeAssignments.orgId, orgId)];

  if (filters.userId) {
    conditions.push(eq(feeAssignments.userId, filters.userId));
  }
  if (filters.year) {
    conditions.push(eq(feeAssignments.year, filters.year));
  }
  if (filters.feeTierId) {
    conditions.push(eq(feeAssignments.feeTierId, filters.feeTierId));
  }

  return dbAdmin.query.feeAssignments.findMany({
    where: and(...conditions),
    with: {
      feeTier: true,
    },
  });
}

/**
 * Get user payment status view data.
 * This view combines fee assignments, payments, and calculates balance.
 */
export async function getUserPaymentStatus(orgId: string, userId?: string, year?: number) {
  const conditions: SQL[] = [eq(userPaymentStatus.orgId, orgId)];

  if (userId) {
    conditions.push(eq(userPaymentStatus.userId, userId));
  }
  if (year) {
    conditions.push(eq(userPaymentStatus.year, year));
  }

  return dbAdmin
    .select()
    .from(userPaymentStatus)
    .where(and(...conditions));
}

type DuesPaymentFilters = {
  userId?: string;
  year?: number;
  /**
   * Opt-in filter for the year-scoped rows only (`event_id IS NULL`), the ADR-132 annual path.
   * Without it a year filter also matches event rows that carry that year. Event rows are read
   * with `listEventDuesPayments`, not here.
   */
  annualOnly?: boolean;
};

/**
 * List dues_payments rows for the org. Includes the underlying payment row
 * (paymentStatus, amount, paymentDate, paymentMethod) via Drizzle relations.
 *
 * Used by the MCP `playaos_list_dues` tool.
 */
export async function listDuesPayments(orgId: string, filters: DuesPaymentFilters = {}) {
  const conditions: SQL[] = [eq(duesPayments.orgId, orgId)];

  if (filters.userId !== undefined) conditions.push(eq(duesPayments.userId, filters.userId));
  if (filters.year !== undefined) conditions.push(eq(duesPayments.year, filters.year));
  if (filters.annualOnly) conditions.push(isNull(duesPayments.eventId));

  return dbAdmin.query.duesPayments.findMany({
    where: and(...conditions),
    with: {
      payment: {
        columns: { id: true, paymentStatus: true, amount: true, paymentDate: true, paymentMethod: true },
      },
    },
  });
}

/**
 * List dues_payments rows via the RLS client. The org boundary is
 * enforced by Postgres RLS, so only the caller's org's rows are
 * returned. The eager-loaded `payment` relation hits `payments`, which
 * also has RLS active — same org boundary applies, so the join
 * resolves for in-org rows.
 */
export async function listDuesPaymentsRls(
  ctx: { supabaseUserId: string; orgId: string },
  filters: DuesPaymentFilters = {},
) {
  const conditions: SQL[] = [];
  if (filters.userId !== undefined) conditions.push(eq(duesPayments.userId, filters.userId));
  if (filters.year !== undefined) conditions.push(eq(duesPayments.year, filters.year));

  return dbRls.rls(buildRlsToken(ctx), (tx) =>
    tx.query.duesPayments.findMany({
      where: conditions.length > 0 ? and(...conditions) : undefined,
      with: {
        payment: {
          columns: { id: true, paymentStatus: true, amount: true, paymentDate: true, paymentMethod: true },
        },
      },
    }),
  );
}

type DuesStatusFilters = {
  userId?: string;
  year?: number;
  /** Computed status from the view: 'unpaid' | 'partial' | 'paid'. */
  paymentStatus?: "unpaid" | "partial" | "paid";
  limit?: number;
  offset?: number;
};

/**
 * Get dues status rows from the `user_payment_status` view, scoped to the
 * org and optionally narrowed to a single user and/or year. Returns one
 * row per matching (user, year) with their amountOwed / amountPaid /
 * balance / paymentStatus. Callers can group/aggregate as needed.
 */
export async function getDuesStatus(orgId: string, filters: DuesStatusFilters = {}) {
  const conditions: SQL[] = [eq(userPaymentStatus.orgId, orgId)];
  if (filters.userId !== undefined) conditions.push(eq(userPaymentStatus.userId, filters.userId));
  if (filters.year !== undefined) conditions.push(eq(userPaymentStatus.year, filters.year));
  if (filters.paymentStatus !== undefined) conditions.push(eq(userPaymentStatus.paymentStatus, filters.paymentStatus));

  // Stable order so cursor (offset) pagination is deterministic across pages.
  const query = dbAdmin
    .select({
      userId: userPaymentStatus.userId,
      year: userPaymentStatus.year,
      paymentStatus: userPaymentStatus.paymentStatus,
      amountOwed: userPaymentStatus.amountOwed,
      amountPaid: userPaymentStatus.amountPaid,
      balance: userPaymentStatus.balance,
    })
    .from(userPaymentStatus)
    .where(and(...conditions))
    .orderBy(asc(userPaymentStatus.userId), desc(userPaymentStatus.year));

  if (filters.limit !== undefined) return query.limit(filters.limit).offset(filters.offset ?? 0);
  return query;
}

/**
 * Aggregate dues for an org grouped by paymentStatus. Returns count and
 * total balance per status. Used by the MCP `playaos://dues` resource
 * to render a compact overview. Postgres sums the numeric balance with
 * arbitrary precision (no float drift); the result is returned as a
 * decimal string for the caller to format.
 */
export async function aggregateDuesByStatus(
  orgId: string,
): Promise<Array<{ paymentStatus: string | null; count: number; totalBalance: string }>> {
  return dbAdmin
    .select({
      paymentStatus: userPaymentStatus.paymentStatus,
      count: sql<number>`count(*)::int`,
      totalBalance: sql<string>`coalesce(sum(${userPaymentStatus.balance}), 0)::text`,
    })
    .from(userPaymentStatus)
    .where(eq(userPaymentStatus.orgId, orgId))
    .groupBy(userPaymentStatus.paymentStatus);
}

/**
 * Event counterpart of `aggregateDuesByStatus`: per-participant dues rows from the
 * `event_user_payment_status` view grouped by event and payment status, org-scoped. Used by the
 * MCP `playaos://dues` resource for its per-event breakdown. Balances are summed in Postgres and
 * returned as decimal strings.
 */
export async function aggregateEventDuesByStatus(
  orgId: string,
): Promise<Array<{ eventId: string; paymentStatus: string; count: number; totalBalance: string }>> {
  return dbAdmin
    .select({
      eventId: eventUserPaymentStatus.eventId,
      paymentStatus: eventUserPaymentStatus.paymentStatus,
      count: sql<number>`count(*)::int`,
      totalBalance: sql<string>`coalesce(sum(${eventUserPaymentStatus.balance}), 0)::text`,
    })
    .from(eventUserPaymentStatus)
    .where(eq(eventUserPaymentStatus.orgId, orgId))
    .groupBy(eventUserPaymentStatus.eventId, eventUserPaymentStatus.paymentStatus);
}

/**
 * Per-member dues state from the `member_dues_status` view (PLA-1336): paid
 * base/RV dues, RV shelter/amperage, donation totals and this year's attendance.
 * Ordered by name for the admin dues page. Org-scoped, optionally by year.
 */
export async function listMemberDuesStatus(orgId: string, filters: { year?: number } = {}) {
  const conditions: SQL[] = [eq(memberDuesStatus.orgId, orgId)];
  if (filters.year !== undefined) conditions.push(eq(memberDuesStatus.year, filters.year));

  return dbAdmin
    .select()
    .from(memberDuesStatus)
    .where(and(...conditions))
    .orderBy(asc(memberDuesStatus.name));
}

/**
 * Per-member finance and attendance for one explicitly selected canonical event.
 * `hasLoggedIn` uses the same `has_user_logged_in` helper as `member_dues_status`
 * (PLA-1343), so the admin status contract is identical on both paths. The helper
 * looks up auth.users.id, so it takes the member's `supabase_user_id`, not the
 * profile id the view exposes as `user_id` (playa-0i3qp.23).
 */
export async function listEventMemberDuesStatus(orgId: string, eventId: string) {
  const v = eventMemberDuesStatus;
  const member = alias(profiles, "event_member_dues_status_member");
  return dbAdmin
    .select({
      orgId: v.orgId,
      eventId: v.eventId,
      userId: v.userId,
      name: v.name,
      email: v.email,
      memberStatus: v.memberStatus,
      participationStatus: v.participationStatus,
      attendanceResponse: v.attendanceResponse,
      hasPaidBaseDues: v.hasPaidBaseDues,
      hasPaidRvDues: v.hasPaidRvDues,
      rvType: v.rvType,
      totalPaid: v.totalPaid,
      totalDonations: v.totalDonations,
      ownsRvShelter: v.ownsRvShelter,
      rvAmperage: v.rvAmperage,
      hasLoggedIn: sql<boolean>`COALESCE(public.has_user_logged_in(${member.supabaseUserId}), false)`,
    })
    .from(eventMemberDuesStatus)
    .leftJoin(member, and(eq(member.id, v.userId), eq(member.orgId, v.orgId)))
    .where(and(eq(eventMemberDuesStatus.orgId, orgId), eq(eventMemberDuesStatus.eventId, eventId)))
    .orderBy(asc(eventMemberDuesStatus.name));
}

/**
 * Event-owned dues lines with their payor and payment state. Payment roots can
 * span events, so expose the event line total and safe payment metadata rather
 * than the root transaction amount. Callers using dbAdmin must authorize an
 * organizer for the selected event.
 */
export async function listEventDuesPayments(
  orgId: string,
  eventId: string,
  filters: { userId?: string; duesType?: DuesTypeValue } = {},
) {
  const conditions: SQL[] = [eq(duesPayments.orgId, orgId), eq(duesPayments.eventId, eventId)];
  if (filters.userId !== undefined) conditions.push(eq(duesPayments.userId, filters.userId));
  if (filters.duesType !== undefined) conditions.push(eq(duesPayments.duesType, filters.duesType));

  const effectiveTimestamp = sql`coalesce(${payments.paymentDate}, ${duesPayments.createdAt})`;
  const payer = alias(profiles, "event_dues_payment_payer");
  return dbAdmin
    .select({
      id: duesPayments.id,
      eventId: duesPayments.eventId,
      paymentId: duesPayments.paymentId,
      userId: duesPayments.userId,
      name: profiles.name,
      email: profiles.email,
      paidByName: payer.name,
      description: duesPayments.description,
      total: duesPayments.total,
      duesType: duesPayments.duesType,
      lineRefunded: duesPayments.refunded,
      paymentStatus: payments.paymentStatus,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      paymentRefundedAt: payments.refundedAt,
    })
    .from(duesPayments)
    .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, orgId)))
    .leftJoin(profiles, and(eq(profiles.id, duesPayments.userId), eq(profiles.orgId, orgId)))
    .leftJoin(payer, and(eq(payer.id, duesPayments.paidByUserId), eq(payer.orgId, orgId)))
    .where(and(...conditions))
    .orderBy(desc(effectiveTimestamp), asc(duesPayments.id));
}

/**
 * Per-tier dues totals from the annual `dues_summary` view or the event-scoped
 * `event_dues_summary` view. Event identity takes precedence over year.
 */
export async function listDuesSummary(orgId: string, filters: { eventId?: string; year?: number } = {}) {
  if (filters.eventId !== undefined) {
    return dbAdmin
      .select()
      .from(eventDuesSummary)
      .where(and(eq(eventDuesSummary.orgId, orgId), eq(eventDuesSummary.eventId, filters.eventId)));
  }

  const conditions: SQL[] = [eq(duesSummary.orgId, orgId)];
  if (filters.year !== undefined) conditions.push(eq(duesSummary.year, filters.year));

  return dbAdmin
    .select()
    .from(duesSummary)
    .where(and(...conditions));
}

/**
 * Members who paid a given dues type in a year from `dues_payments` (PLA-1336),
 * only counting non-refunded lines on a succeeded, non-refunded payment. The
 * admin dues drill-down renders these sorted by name.
 */
export async function listDuesTypePayors(orgId: string, filters: { duesType: DuesTypeValue; year: number }) {
  return dbAdmin
    .select({
      id: duesPayments.id,
      userId: duesPayments.userId,
      name: profiles.name,
      email: profiles.email,
      amount: duesPayments.total,
      paidAt: payments.paymentDate,
    })
    .from(duesPayments)
    .innerJoin(
      payments,
      and(
        eq(payments.id, duesPayments.paymentId),
        eq(payments.orgId, orgId),
        eq(payments.paymentStatus, "succeeded"),
        isNull(payments.refundedAt),
      ),
    )
    .leftJoin(profiles, and(eq(profiles.id, duesPayments.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(duesPayments.orgId, orgId),
        eq(duesPayments.year, filters.year),
        eq(duesPayments.duesType, filters.duesType),
        eq(duesPayments.refunded, false),
      ),
    )
    .orderBy(asc(profiles.name));
}

export type AnnualPaymentStatusRow = {
  userId: string;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string;
  paymentStatus: "paid" | "partial" | "unpaid";
};

/**
 * `user_payment_status` for an explicit camp year. The view pins every row to the org's latest
 * active year, so filtering it by any other year returns nothing; this evaluates the same ledger
 * functions for `year`, over the same profiles, and matches the view for the active year.
 */
export async function getAnnualPaymentStatus(orgId: string, year: number): Promise<AnnualPaymentStatusRow[]> {
  return dbAdmin.execute<AnnualPaymentStatusRow>(sql`
    SELECT
      p.id AS "userId",
      amt.owed::text AS "amountOwed",
      amt.paid::text AS "amountPaid",
      (COALESCE(amt.owed, 0) - COALESCE(amt.paid, 0))::text AS "balance",
      public.get_payment_status(p.id, ${year}::int) AS "paymentStatus"
    FROM public.profiles p
    CROSS JOIN LATERAL (
      SELECT public.get_amount_owed(p.id, ${year}::int) AS owed, public.get_amount_paid(p.id, ${year}::int) AS paid
    ) amt
    WHERE p.org_id = ${orgId}
    ORDER BY p.id
  `);
}

export type AnnualMemberDuesStatusRow = {
  hasPaidBaseDues: boolean;
  hasPaidRvDues: boolean;
  rvType: string | null;
  totalPaid: string;
  ownsRvShelter: boolean;
  rvAmperage: number | null;
};

/**
 * One member's `member_dues_status` dues and RV columns for an explicit camp year. The view pins
 * every row to the org's latest active year; this repeats its rules with `year` as a parameter,
 * including which members get a row (approved/active, or an admin). Undefined when the member
 * would have no row.
 */
export async function getAnnualMemberDuesStatus(
  orgId: string,
  profileId: string,
  year: number,
): Promise<AnnualMemberDuesStatusRow | undefined> {
  const rows = await dbAdmin.execute<AnnualMemberDuesStatusRow>(sql`
    SELECT
      COALESCE(dp_agg.has_paid_base_dues, false) AS "hasPaidBaseDues",
      COALESCE(dp_agg.has_paid_rv_dues, false) AS "hasPaidRvDues",
      dp_agg.rv_type AS "rvType",
      COALESCE(dp_agg.total_paid, 0)::text AS "totalPaid",
      COALESCE(s_agg.owns_rv_shelter, false) AS "ownsRvShelter",
      s_agg.rv_amperage AS "rvAmperage"
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT
        bool_or(dp.dues_type = ANY (ARRAY['base_dues', 'standard_dues', 'supporter_dues', 'patron_dues']::public.dues_type[])) AS has_paid_base_dues,
        bool_or(dp.dues_type = ANY (ARRAY['rv_30amp', 'rv_50amp']::public.dues_type[])) AS has_paid_rv_dues,
        (array_agg(dp.dues_type::text) FILTER (WHERE dp.dues_type = ANY (ARRAY['rv_30amp', 'rv_50amp']::public.dues_type[])))[1] AS rv_type,
        COALESCE(sum(dp.total) FILTER (WHERE dp.dues_type = ANY (ARRAY['base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp']::public.dues_type[])), 0) AS total_paid
      FROM public.dues_payments dp
      JOIN public.payments pay ON pay.id = dp.payment_id AND pay.org_id = p.org_id
      WHERE dp.user_id = p.id
        AND dp.org_id = p.org_id
        AND pay.payment_status = 'succeeded'
        AND pay.refunded_at IS NULL
        AND dp.refunded = false
        AND dp.year = ${year}::int
    ) dp_agg ON true
    LEFT JOIN LATERAL (
      SELECT (count(*) > 0) AS owns_rv_shelter, (array_agg(s.rv_amperage))[1] AS rv_amperage
      FROM public.shelters s
      WHERE s.owner_user_id = p.id
        AND s.org_id = p.org_id
        AND s.shelter_type = ANY (ARRAY['rv', 'trailer'])
        AND s.year = ${year}::int
    ) s_agg ON true
    WHERE p.org_id = ${orgId}
      AND p.id = ${profileId}
      AND (p.status = ANY (ARRAY['approved', 'active']) OR p.role = ANY (ARRAY['admin', 'super_admin']))
  `);
  return rows[0];
}
