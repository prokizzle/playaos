import { getAnnualPaymentStatus, getEventUserPaymentStatus, listEventDuesPayments } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { statusCountsAgainstMemberCap } from "@playa-os/db/plan-limits";
import {
  bikeRentals,
  campYears,
  duesPayments,
  eventParticipations,
  events,
  feeAssignments,
  feeTiers,
  memberAddOns,
  organizations,
  payments,
  profiles,
  refundEvents,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { eventUserPaymentStatus } from "@playa-os/db/schema/views";
import { profileHasExplicitAdminRole } from "@playa-os/portal-auth/roles";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { orgOrigin } from "@playa-os/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { PaymentReminderEmail } from "../email/templates/payment-reminder";
import { GivebutterClient } from "../givebutter/client";
import { getGivebutterSecrets } from "../givebutter/credentials";
import { requireVerifiedGivebutterRefund } from "../givebutter/verify-refund";
import { notifyAdminsOfMemberChange } from "../notifications/logistics";
import { sendPush } from "../notifications/push";
import { lockOrgKeyShare } from "../participation/org-lock";
import { getActiveYear } from "../settings/camp-year-lifecycle-reads";
import { lockShelterProfiles } from "../shelters/profile-lock";
import { applyProfileLifecycle } from "./dues-scope";
import type { PaymentReadScope } from "./read-scope";
import { lockRefundedRentalWindows } from "./refund-rental-locks";
import { reverseRefundedScholarships } from "./refund-scholarships";
import { assertNotReversed, type ReversalGuardMessages } from "./reversal-guard";

/**
 * A provider refund (refund / link_refund) marks the whole payment refunded, so it must not undo a
 * manual reversal (playa-0i3qp.11.78; see `assertNotReversed`).
 */
const REFUND_REVERSAL_MESSAGES: ReversalGuardMessages = {
  reversalEntry: "A refund or void entry cannot itself be refunded",
  alreadyReversed: "This payment was already voided or refunded in the ledger; it cannot be refunded again",
};

export type AdminPaymentOperation =
  | {
      action: "manual_payment";
      payerId: string;
      paidForUserId?: string | null;
      amount: number;
      method: string;
      notes?: string;
    }
  | { action: "assign_fee"; memberId: string; feeTierId: string; feeType: "base" | "addon" }
  | { action: "refund"; paymentId: string }
  | { action: "link_refund"; refundEventId: string; paymentId: string }
  | { action: "nudge"; memberIds: string[] };
export async function requireFinanceProfile(orgId: string, profileId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    columns: { role: true, adminRoles: true, isDeveloper: true, status: true },
  });
  if (
    !profile ||
    !statusCountsAgainstMemberCap(profile.status ?? "") ||
    !(
      profileHasExplicitAdminRole(profile, "finance") ||
      (Array.isArray(profile.adminRoles) && profile.adminRoles.includes("super_admin"))
    )
  )
    throw new ForbiddenError("Finance role required");
}
export async function getUnmatchedRefunds(orgId: string) {
  return dbAdmin
    .select({
      id: refundEvents.id,
      amount: refundEvents.amount,
      method: refundEvents.method,
      reason: refundEvents.reason,
      refundedAt: refundEvents.refundedAt,
      givebutterRefundId: refundEvents.givebutterRefundId,
    })
    .from(refundEvents)
    .where(and(eq(refundEvents.orgId, orgId), isNull(refundEvents.paymentId)))
    .orderBy(desc(refundEvents.refundedAt));
}
export async function getMemberPayments(orgId: string, memberId: string) {
  return dbAdmin
    .select({
      id: payments.id,
      amount: payments.amount,
      paymentStatus: payments.paymentStatus,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
    })
    .from(payments)
    .where(and(eq(payments.orgId, orgId), eq(payments.userId, memberId), eq(payments.paymentStatus, "succeeded")))
    .orderBy(desc(payments.paymentDate));
}
type PaymentStatusRow = {
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string | null;
  paymentStatus: string | null;
};
function summarizePaymentStatus(rows: PaymentStatusRow[]) {
  return {
    totalUsers: rows.length,
    totalOwed: rows.reduce((s, r) => s + Number(r.amountOwed ?? 0), 0),
    totalPaid: rows.reduce((s, r) => s + Number(r.amountPaid ?? 0), 0),
    totalBalance: rows.reduce((s, r) => s + Number(r.balance ?? 0), 0),
    paidCount: rows.filter((r) => r.paymentStatus === "paid").length,
    partialCount: rows.filter((r) => r.paymentStatus === "partial").length,
    unpaidCount: rows.filter((r) => r.paymentStatus === "unpaid").length,
  };
}
/**
 * Balance totals: the event's participants on the event path, else the year's ledger. The annual
 * read evaluates the `user_payment_status` rules for the requested year, since the view itself only
 * has rows for the latest active year.
 */
export async function getAdminPaymentSummary(orgId: string, scope: PaymentReadScope) {
  if (scope.eventId) return summarizePaymentStatus(await getEventUserPaymentStatus(orgId, scope.eventId));
  return summarizePaymentStatus(await getAnnualPaymentStatus(orgId, scope.year));
}
interface MonarchRow {
  date: string | null;
  merchant: string | null;
  categoryUserId: string | null;
  amount: string | null;
}
function toMonarchCsv(rows: MonarchRow[], categories: Map<string | null, string | null>) {
  const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return {
    csv:
      "\uFEFF" +
      [
        "Date,Merchant,Category,Amount",
        ...rows.map((row) =>
          [
            row.date?.slice(0, 10) ?? "",
            cell(row.merchant ?? "Unknown"),
            cell(categories.get(row.categoryUserId ?? "") ?? "Camp Dues"),
            Number(row.amount).toFixed(2),
          ].join(","),
        ),
      ].join("\n"),
  };
}
async function feeCategories(orgId: string, scope: PaymentReadScope) {
  const fees = await dbAdmin
    .select({ userId: feeAssignments.userId, name: feeTiers.name })
    .from(feeAssignments)
    .innerJoin(feeTiers, and(eq(feeTiers.id, feeAssignments.feeTierId), eq(feeTiers.orgId, orgId)))
    .where(
      and(
        eq(feeAssignments.orgId, orgId),
        scope.eventId
          ? eq(feeAssignments.eventId, scope.eventId)
          : and(eq(feeAssignments.year, scope.year), isNull(feeAssignments.eventId)),
      ),
    );
  return new Map<string | null, string | null>(fees.map((row) => [row.userId, row.name]));
}
/**
 * Payer name per payment root, as the annual export resolves it (`payments.user_id`, org-scoped).
 * A line's `user_id` is who the dues are for, which is not the payer when someone paid for them.
 */
async function paymentPayerNames(orgId: string, paymentIds: string[]) {
  if (!paymentIds.length) return new Map<string, string | null>();
  const rows = await dbAdmin
    .select({ id: payments.id, name: profiles.name })
    .from(payments)
    .leftJoin(profiles, and(eq(profiles.id, payments.userId), eq(profiles.orgId, orgId)))
    .where(and(eq(payments.orgId, orgId), inArray(payments.id, paymentIds)));
  return new Map(rows.map((row) => [row.id, row.name]));
}
/**
 * Event dues lines on succeeded payments, as Monarch rows. A payment can pay for several events, so
 * each row is the event's line total, not the payment root. `from`/`to` bound the payment date only
 * when sent; an event already bounds the range, so there is no default window.
 */
async function eventMonarchRows(orgId: string, eventId: string, input: { from?: string; to?: string }) {
  const lines = (await listEventDuesPayments(orgId, eventId))
    .filter((line): line is typeof line & { paymentDate: string } => {
      if (line.paymentStatus !== "succeeded" || !line.paymentDate) return false;
      const day = line.paymentDate.slice(0, 10);
      return (!input.from || day >= input.from) && (!input.to || day <= input.to);
    })
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
  const payers = await paymentPayerNames(orgId, [...new Set(lines.map((line) => line.paymentId))]);
  return lines.map((line) => ({
    date: line.paymentDate,
    // The line's paid_by_user_id is the payer too; the beneficiary (`line.name`) is not.
    merchant: payers.get(line.paymentId) ?? line.paidByName ?? null,
    categoryUserId: line.userId,
    amount: line.total,
  }));
}
/** Monarch CSV: the event's dues lines, or (annual) succeeded payments from Jan 1 of the year. */
export async function exportMonarchPayments(
  orgId: string,
  scope: PaymentReadScope,
  input: { from?: string; to?: string } = {},
) {
  if (scope.eventId) {
    const [rows, categories] = await Promise.all([
      eventMonarchRows(orgId, scope.eventId, input),
      feeCategories(orgId, scope),
    ]);
    return toMonarchCsv(rows, categories);
  }
  const rows = await dbAdmin
    .select({
      amount: payments.amount,
      date: payments.paymentDate,
      merchant: profiles.name,
      categoryUserId: payments.userId,
    })
    .from(payments)
    .leftJoin(profiles, and(eq(profiles.id, payments.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(payments.orgId, orgId),
        eq(payments.paymentStatus, "succeeded"),
        gte(payments.paymentDate, input.from ?? `${scope.year}-01-01`),
        lte(payments.paymentDate, `${input.to ?? new Date().toISOString().slice(0, 10)}T23:59:59.999Z`),
      ),
    )
    .orderBy(asc(payments.paymentDate));
  return toMonarchCsv(rows, await feeCategories(orgId, scope));
}
function tierInScope(tier: { eventId: string | null; year: number | null }, scope: PaymentReadScope) {
  return scope.eventId ? tier.eventId === scope.eventId : tier.eventId === null && tier.year === scope.year;
}

/** Fully paid in `scope`: `event_user_payment_status` on the event path, `get_payment_status` on the annual one. */
/** Visible participation in one event; declined and cancelled count as none (ADR-128). */
async function hasVisibleParticipation(tx: Tx, orgId: string, eventId: string, profileId: string) {
  const [row] = await tx
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Balances for a payment reminder: the event's visible participants, or the annual ledger for the
 * requested `year`. The annual path calls the ledger functions for that year directly, because
 * `user_payment_status` only projects the active camp year.
 */
async function nudgeRows(orgId: string, scope: PaymentReadScope, ids: string[]) {
  if (!scope.eventId) {
    const year = scope.year;
    return dbAdmin
      .select({
        userId: profiles.id,
        name: profiles.name,
        email: profiles.email,
        amountOwed: sql<string>`public.get_amount_owed(${profiles.id}, ${year}::int)`,
        amountPaid: sql<string>`public.get_amount_paid(${profiles.id}, ${year}::int)`,
      })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ids)));
  }
  const v = eventUserPaymentStatus;
  return dbAdmin
    .select({ userId: v.userId, name: v.name, email: v.email, amountOwed: v.amountOwed, amountPaid: v.amountPaid })
    .from(v)
    .where(
      and(
        eq(v.orgId, orgId),
        eq(v.eventId, scope.eventId),
        inArray(v.userId, ids),
        inArray(v.participationStatus, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
      ),
    );
}

type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/**
 * Apply one finance operation. `scope` is the caller's resolved event or year (ADR-132), never a
 * clock guess: required for `manual_payment` and `nudge`; optional for `assign_fee`, where the fee
 * tier decides the scope and a sent scope must agree with it. Refunds act on an org-wide payment
 * root (ADR-129) and take no scope.
 */
export async function applyAdminPaymentOperation(
  orgId: string,
  actorId: string,
  input: AdminPaymentOperation,
  scope?: PaymentReadScope,
): Promise<{ success: true; paymentId?: string; sent?: number; failed?: number }> {
  if (input.action === "nudge") {
    const ids = [...new Set(input.memberIds)];
    if (!ids.length) return { success: true, sent: 0, failed: 0 };
    if (!scope) throw new ValidationError("A payment reminder needs an event or year");
    // The annual reminder links to /member/pay-dues or /member/payments, which both read the
    // active camp year, so a reminder for any other year would point members at the wrong balance.
    if (!scope.eventId) {
      const active = await getActiveYear(orgId);
      if (active?.year !== scope.year) {
        throw new ValidationError(
          "An annual payment reminder covers only the active camp year; send eventId for an event",
        );
      }
    }
    // /member/pay-dues serves published events only, so a reminder for a draft or archived event
    // would send members to a 404. Checked before any email or push; other finance operations on
    // that event (corrections, refunds) stay available.
    if (scope.eventId) {
      const event = await dbAdmin.query.events.findFirst({
        where: and(eq(events.orgId, orgId), eq(events.id, scope.eventId)),
        columns: { status: true },
      });
      if (!event) throw new NotFoundError("Event");
      if (event.status !== "published")
        throw new ValidationError("Payment reminders can be sent only for a published event");
    }
    const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
    if (!org) throw new NotFoundError("Camp");
    const customDomain = Boolean(org.customDomain && org.customDomainVerifiedAt);
    // An event reminder goes to the canonical portal origin: the Wafflecamp custom-domain redirect
    // to the portal checkout forwards only the path, so ?eventId= would be lost there and the
    // member would land on their saved or default event instead.
    const origin = customDomain && !scope.eventId ? `https://${org.customDomain}` : orgOrigin(org.slug);
    const rows = await nudgeRows(orgId, scope, ids);
    // An event reminder opens that event's checkout: /member/pay-dues resolves ?eventId= through the
    // portal's request event context (/member/payments reads annual status only).
    const paymentPath = scope.eventId
      ? `/member/pay-dues?eventId=${encodeURIComponent(scope.eventId)}`
      : customDomain
        ? "/member/payments"
        : "/member/pay-dues";
    const pushPath = scope.eventId ? paymentPath : "/member/payments";
    let sent = 0;
    let failed = ids.length - rows.length;
    for (const row of rows) {
      if (!row.userId || !row.email || !row.name) {
        failed++;
        continue;
      }
      const balance = Number(row.amountOwed ?? 0) - Number(row.amountPaid ?? 0);
      // Paid, or no fee assigned: nothing to remind about. Neither sent nor failed.
      if (balance <= 0) continue;
      const outcome = await sendEmail({
        orgId,
        memberId: row.userId,
        to: row.email,
        subject: "Camp dues payment reminder",
        emailType: "payment_nudge",
        react: PaymentReminderEmail({
          firstName: row.name.split(" ")[0],
          amountOwed: balance,
          dueDate: "ASAP",
          paymentUrl: `${origin}${paymentPath}`,
        }),
      });
      if (outcome.success) {
        sent++;
        await sendPush({
          orgId,
          userIds: [row.userId],
          title: "Payment reminder",
          body: `Your camp dues balance is $${balance.toFixed(2)}`,
          category: "payment_nudge",
          data: { url: pushPath },
        });
      } else failed++;
    }
    return { success: true, sent, failed };
  }
  if (input.action === "manual_payment") {
    if (!scope) throw new ValidationError("A manual payment needs an event or year");
    const { year } = scope;
    const eventId = scope.eventId ?? null;
    if (
      !eventId &&
      !(await dbAdmin.query.campYears.findFirst({
        where: and(eq(campYears.orgId, orgId), eq(campYears.year, year)),
        columns: { year: true },
      }))
    )
      throw new ValidationError("Camp year not found");
    const recipientId = input.paidForUserId || input.payerId;
    // `scope` is already the year's ledger: the route resolves a year with one event to that event
    // (ADR-132), and the annual functions exclude event rows, so an annual line and status check in
    // an event year would read nothing owed and promote the member while the event balance is
    // unpaid (playa-0i3qp.29).
    const paymentId = await dbAdmin.transaction(async (tx) => {
      // Organization, then profiles, then ledger rows: the payment insert takes the org KEY SHARE
      // anyway, and an admin member edit holds the org FOR UPDATE before it locks a profile.
      await lockOrgKeyShare(tx, orgId);
      const ids = [...new Set([input.payerId, recipientId])];
      const members = await tx
        .select({ id: profiles.id, status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ids)))
        .orderBy(profiles.id)
        .for("update");
      if (members.length !== ids.length) throw new NotFoundError("Member");
      // The line belongs to the member it covers, so that member must take part in the event.
      if (eventId && !(await hasVisibleParticipation(tx, orgId, eventId, recipientId)))
        throw new ValidationError("Member does not participate in this event");
      const [payment] = await tx
        .insert(payments)
        .values({
          orgId,
          userId: input.payerId,
          amount: String(input.amount),
          paymentMethod: input.method,
          paymentStatus: "succeeded",
          paymentDate: new Date().toISOString(),
          rawWebhookData: { manual: true, notes: input.notes ?? "", paid_for_user_id: input.paidForUserId ?? null },
        })
        .returning({ id: payments.id });
      if (!payment) throw new Error("Payment insert returned no row");
      await tx.insert(duesPayments).values({
        orgId,
        paymentId: payment.id,
        userId: recipientId,
        paidByUserId: recipientId !== input.payerId ? input.payerId : null,
        description: input.notes || "Manual payment",
        itemType: "manual",
        price: String(input.amount),
        discount: "0",
        total: String(input.amount),
        quantity: 1,
        category: "base_dues",
        duesType: "base_dues",
        eventId,
        // An event line carries no year: get_amount_paid sums by year, so a year here would also
        // count this event payment toward the annual balance (matches the webhook's duesYear).
        year: eventId ? null : year,
      });
      // The profile lifecycle follows any paid active-year ledger: a payment toward a past or archived
      // event is recorded but promotes no one (playa-0i3qp.11.3.16, .11.28).
      await applyProfileLifecycle(tx, orgId, scope, {
        action: "recordManualPayment",
        memberId: recipientId,
        to: "active",
      });
      return payment.id;
    });
    return { success: true, paymentId };
  }
  if (input.action === "assign_fee") {
    await dbAdmin.transaction(async (tx) => {
      // The org, then the acting admin's and the member's profiles together in id order, before the
      // fee row (event-row-lock-order.md). The row references both (assigned_by, user_id), so a
      // profile delete of the two cannot lock them in the other order. A member's own shelter create
      // holds that profile NO KEY UPDATE across its add-on check and write, so the two serialize
      // instead of this assignment landing between them.
      await lockOrgKeyShare(tx, orgId);
      const locked = await lockShelterProfiles(tx, orgId, [actorId, input.memberId]);
      const member = locked.has(input.memberId);
      const tier = await tx.query.feeTiers.findFirst({
        where: and(eq(feeTiers.orgId, orgId), eq(feeTiers.id, input.feeTierId)),
        columns: { id: true, year: true, eventId: true },
      });
      if (!member || !tier) throw new NotFoundError("Member or fee tier");
      // The tier owns the scope: an event tier is assigned for its event, an annual tier for its year.
      if (scope && !tierInScope(tier, scope))
        throw new ValidationError("Fee tier does not belong to the requested event or year");
      const values = {
        orgId,
        userId: input.memberId,
        eventId: tier.eventId,
        // An event assignment carries no year, like event dues lines: year-keyed annual totals
        // (`get_amount_owed`, `user_payment_status`) must not count an event fee.
        year: tier.eventId ? null : tier.year,
        feeTierId: tier.id,
        feeType: input.feeType,
        assignedBy: actorId,
      };
      const set = { feeTierId: tier.id, assignedBy: actorId };
      if (tier.eventId) {
        if (!(await hasVisibleParticipation(tx, orgId, tier.eventId, input.memberId)))
          throw new ValidationError("Member does not participate in this fee tier's event");
        await tx
          .insert(feeAssignments)
          .values(values)
          .onConflictDoUpdate({
            target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
            targetWhere: isNotNull(feeAssignments.eventId),
            set,
            setWhere: eq(feeAssignments.orgId, orgId),
          });
        return;
      }
      await tx
        .insert(feeAssignments)
        .values(values)
        .onConflictDoUpdate({
          target: [feeAssignments.orgId, feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
          targetWhere: isNull(feeAssignments.eventId),
          set,
          setWhere: eq(feeAssignments.orgId, orgId),
        });
    });
    return { success: true };
  }
  // Verify provider state before taking row locks. A verified inbox event is already authoritative.
  let refundedAt = new Date().toISOString();
  if (input.action === "refund") {
    const payment = await dbAdmin.query.payments.findFirst({
      where: and(eq(payments.orgId, orgId), eq(payments.id, input.paymentId)),
    });
    if (!payment) throw new NotFoundError("Payment");
    if (payment.paymentStatus !== "succeeded") throw new ConflictError("Only succeeded payments can be refunded");
    if (payment.givebutterTransactionId) {
      const secrets = await getGivebutterSecrets(orgId);
      const verified = await requireVerifiedGivebutterRefund(
        secrets?.apiKey ? new GivebutterClient(secrets.apiKey) : null,
        payment.givebutterTransactionId,
      );
      if (!verified.skipped) refundedAt = verified.refundedAt ?? refundedAt;
    }
  }
  const payer = await dbAdmin.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.id, input.paymentId)))
      .for("update")
      .limit(1);
    if (!payment) throw new NotFoundError("Payment");
    if (payment.paymentStatus !== "succeeded") throw new ConflictError("Only succeeded payments can be refunded");
    await assertNotReversed(tx, orgId, payment, REFUND_REVERSAL_MESSAGES);
    if (!payment.userId) throw new ValidationError("Payment has no associated member");
    const member = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, orgId), eq(profiles.id, payment.userId)),
    });
    if (!member) throw new NotFoundError("Member");
    if (input.action === "link_refund") {
      const [event] = await tx
        .select()
        .from(refundEvents)
        .where(and(eq(refundEvents.orgId, orgId), eq(refundEvents.id, input.refundEventId)))
        .for("update")
        .limit(1);
      if (!event) throw new NotFoundError("Refund event");
      if (event.paymentId) throw new ConflictError("Refund already linked to a payment");
      if (event.status !== "succeeded") throw new ValidationError("Refund has not succeeded");
      refundedAt = event.refundedAt;
      await tx
        .update(refundEvents)
        .set({ paymentId: payment.id, linkedBy: actorId, linkedAt: new Date().toISOString() })
        .where(and(eq(refundEvents.orgId, orgId), eq(refundEvents.id, event.id)));
    }
    await tx
      .update(payments)
      .set({ paymentStatus: "refunded", refundedAt })
      .where(and(eq(payments.orgId, orgId), eq(payments.id, payment.id)));
    const dues = await tx
      .update(duesPayments)
      .set({ refunded: true })
      .where(and(eq(duesPayments.orgId, orgId), eq(duesPayments.paymentId, payment.id)))
      .returning({ userId: duesPayments.userId, eventId: duesPayments.eventId, year: duesPayments.year });
    if (payment.givebutterTransactionId) {
      await lockRefundedRentalWindows(tx, orgId, payment.givebutterTransactionId);
      await tx
        .update(bikeRentals)
        .set({ status: "pending_payment", depositPaid: false, updatedAt: new Date().toISOString() })
        .where(
          and(
            eq(bikeRentals.orgId, orgId),
            eq(bikeRentals.paymentTransactionId, payment.givebutterTransactionId),
            eq(bikeRentals.status, "reserved"),
          ),
        );
      await tx
        .update(memberAddOns)
        .set({ status: "refunded", refundedAt, updatedAt: refundedAt })
        .where(
          and(
            eq(memberAddOns.orgId, orgId),
            eq(memberAddOns.externalTransactionRef, payment.givebutterTransactionId),
            eq(memberAddOns.status, "purchased"),
          ),
        );
    }
    // Dues rows belong to the member the payment covered, which differs from the payer when
    // someone pays on another member's behalf, so reset each recipient's own scholarship: the
    // line's event scholarship, or the annual one of the line's year.
    await reverseRefundedScholarships(tx, orgId, dues);
    return member;
  });
  notifyAdminsOfMemberChange({
    orgId,
    memberId: payer.id,
    memberName: payer.name ?? payer.email ?? "Member",
    changeType: "Payment Refund",
    changeDetails: [`Payment ${input.paymentId} refunded`],
  });
  return { success: true, paymentId: input.paymentId };
}
