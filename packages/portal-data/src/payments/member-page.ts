import { annualRows, getAnnualMemberDuesStatus } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, payments } from "@playa-os/db/schema/payments";
import { eventMemberDuesStatus } from "@playa-os/db/schema/views";
import { givebutterWidgets } from "@playa-os/db/schema/webhooks-integrations";
import { and, desc, eq, isNull, type SQL, sql } from "drizzle-orm";

import type { PaymentReadScope } from "./read-scope";

/** Missing canonical payment context must never be presented as a paid/zero snapshot. */
export class MemberPaymentsUnavailableError extends Error {
  constructor(message = "Member payment information is unavailable") {
    super(message);
    this.name = "MemberPaymentsUnavailableError";
  }
}

/**
 * The member's dues row. An event reads `event_member_dues_status`, which only has rows for the
 * event's participants. A year evaluates the `member_dues_status` rules for that year, since the
 * view itself only has rows for the latest active year.
 */
async function selectDuesStatus(orgId: string, profileId: string, scope: PaymentReadScope) {
  if (!scope.eventId) return getAnnualMemberDuesStatus(orgId, profileId, scope.year);
  const v = eventMemberDuesStatus;
  const [row] = await dbAdmin
    .select({
      hasPaidBaseDues: v.hasPaidBaseDues,
      hasPaidRvDues: v.hasPaidRvDues,
      ownsRvShelter: v.ownsRvShelter,
      rvAmperage: v.rvAmperage,
      rvType: v.rvType,
      totalPaid: v.totalPaid,
    })
    .from(v)
    .where(and(eq(v.orgId, orgId), eq(v.eventId, scope.eventId), eq(v.userId, profileId)))
    .limit(1);
  return row;
}

/**
 * Payments the member made. On the event path, only payments with a dues line for the event; a
 * payment can cover several events, so it shows under each one it paid for. On the annual path, the
 * payments with an annual dues line of the year (`year = Y and event_id IS NULL`) plus the payments
 * with no dues line at all, such as a donation: a payment has no year of its own, and without the
 * line filter the annual history would list every year's and every event's payments
 * (playa-0i3qp.11.100). An unattributed payment is not shown on the event path (playa-0i3qp.11.2.70).
 */
function selectPaymentHistory(orgId: string, profileId: string, scope: PaymentReadScope) {
  const lineOfPayment = sql`${duesPayments.orgId} = ${orgId} and ${duesPayments.paymentId} = ${payments.id}`;
  const scoped = scope.eventId
    ? sql`exists (select 1 from ${duesPayments} where ${lineOfPayment} and ${eq(duesPayments.eventId, scope.eventId)})`
    : sql`(exists (select 1 from ${duesPayments} where ${lineOfPayment} and ${annualRows(duesPayments, scope.year)}) or not exists (select 1 from ${duesPayments} where ${lineOfPayment}))`;
  const conditions: SQL[] = [eq(payments.orgId, orgId), eq(payments.userId, profileId), scoped];
  return dbAdmin
    .select({
      id: payments.id,
      amount: payments.amount,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
      paymentDate: payments.paymentDate,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(and(...conditions))
    .orderBy(desc(sql`coalesce(${payments.paymentDate}, ${payments.createdAt})`));
}

/** The active default donation widget: the event's own, or the year's org-wide one on the annual path. */
function selectDonationWidget(orgId: string, scope: PaymentReadScope) {
  return dbAdmin
    .select({ widgetId: givebutterWidgets.widgetId })
    .from(givebutterWidgets)
    .where(
      and(
        eq(givebutterWidgets.orgId, orgId),
        scope.eventId
          ? eq(givebutterWidgets.eventId, scope.eventId)
          : and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId)),
        eq(givebutterWidgets.isActive, true),
        eq(givebutterWidgets.category, "donation"),
        eq(givebutterWidgets.tierKey, "default"),
      ),
    )
    .limit(1);
}

/**
 * Self-service read model; callers supply the verified org/profile, never browser input, and a
 * scope already resolved under ADR-132.
 */
export async function getMemberPaymentsPage({
  orgId,
  profileId,
  scope,
}: {
  orgId: string;
  profileId: string;
  scope: PaymentReadScope;
}) {
  const [status, history, widgets] = await Promise.all([
    selectDuesStatus(orgId, profileId, scope),
    selectPaymentHistory(orgId, profileId, scope),
    selectDonationWidget(orgId, scope),
  ]);
  if (!status) {
    throw new MemberPaymentsUnavailableError(
      scope.eventId
        ? "Member dues status is unavailable for this event"
        : `Member dues status is unavailable for ${scope.year}`,
    );
  }
  return {
    year: scope.year,
    eventId: scope.eventId ?? null,
    duesStatus: {
      hasPaidBaseDues: status.hasPaidBaseDues ?? false,
      hasPaidRvDues: status.hasPaidRvDues ?? false,
      ownsRvShelter: status.ownsRvShelter ?? false,
      rvAmperage: status.rvAmperage ?? null,
      rvType: status.rvType ?? null,
      totalPaid: Number(status.totalPaid ?? 0),
    },
    payments: history.map(({ createdAt, ...row }) => ({
      ...row,
      amount: Number(row.amount),
      paymentDate: row.paymentDate ?? createdAt,
    })),
    donationWidgetId: widgets[0]?.widgetId ?? null,
  };
}
