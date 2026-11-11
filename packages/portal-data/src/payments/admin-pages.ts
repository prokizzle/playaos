import { annualRows, listDuesSummary } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, eventParticipations, payments, profiles, scholarships } from "@playa-os/db/schema";
import { and, asc, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { getScholarshipStats } from "../scholarships/admin-read";
import { getUnmatchedRefunds } from "./admin";
import type { PaymentReadScope } from "./read-scope";
import { tryUsersWithSucceededPayment } from "./succeeded-payments";
/**
 * Finance dashboard data for one resolved scope (ADR-132). The event path lists the event's dues
 * lines and per-tier totals and offers only its participants for a manual payment; the annual path
 * reads the year. Unmatched provider refunds are org-wide on both.
 */
export async function getAdminPaymentsPage(orgId: string, scope: PaymentReadScope) {
  const { year, eventId } = scope;
  const payer = alias(profiles, "payment_payer");
  const memberFields = { id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status };
  const memberStatuses = inArray(profiles.status, ["active", "inactive", "pending"]);
  const [transactions, summary, unmatchedRefunds, memberProfiles, participantIds] = await Promise.all([
    dbAdmin
      .select({
        id: duesPayments.id,
        userId: duesPayments.userId,
        date: payments.paymentDate,
        createdAt: duesPayments.createdAt,
        memberName: profiles.name,
        memberEmail: profiles.email,
        description: duesPayments.description,
        duesType: duesPayments.duesType,
        amount: duesPayments.total,
        paymentMethod: payments.paymentMethod,
        status: payments.paymentStatus,
        paidByName: payer.name,
        paymentId: duesPayments.paymentId,
      })
      .from(duesPayments)
      .leftJoin(profiles, and(eq(profiles.id, duesPayments.userId), eq(profiles.orgId, orgId)))
      .leftJoin(payer, and(eq(payer.id, duesPayments.paidByUserId), eq(payer.orgId, orgId)))
      .leftJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, orgId)))
      .where(
        and(
          eq(duesPayments.orgId, orgId),
          eventId ? eq(duesPayments.eventId, eventId) : annualRows(duesPayments, year),
          ne(duesPayments.duesType, "other"),
        ),
      )
      .orderBy(desc(duesPayments.createdAt)),
    listDuesSummary(orgId, eventId ? { eventId } : { year }),
    getUnmatchedRefunds(orgId),
    dbAdmin
      .select(memberFields)
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), memberStatuses))
      .orderBy(asc(profiles.name)),
    eventId
      ? dbAdmin
          .select({ id: eventParticipations.profileId })
          .from(eventParticipations)
          .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)))
      : undefined,
  ]);
  const participants = participantIds ? new Set(participantIds.map((row) => row.id)) : undefined;
  return {
    year,
    eventId: eventId ?? null,
    transactions: transactions.map((row) => ({
      ...row,
      date: row.date ?? row.createdAt,
      memberName: row.memberName ?? "Unknown",
      memberEmail: row.memberEmail ?? "",
      amount: Number(row.amount ?? 0),
      paymentMethod: row.paymentMethod ?? "unknown",
      status: row.status ?? "pending",
    })),
    typeBreakdown: summary
      .filter((row) => row.duesType !== "other")
      .map((row) => ({
        duesType: row.duesType,
        type: row.displayName || row.duesType?.replaceAll("_", " ") || "Other",
        count: Number(row.paymentCount ?? 0),
        total: Number(row.totalCollected ?? 0),
      })),
    unmatchedRefunds,
    membersForPayment: memberProfiles
      .filter((row) => row.status === "active" && (!participants || participants.has(row.id)))
      .map((row) => ({ id: row.id, name: row.name ?? "", email: row.email ?? "", balance: 0 })),
    membersForRefund: unmatchedRefunds.length
      ? memberProfiles.map((row) => ({ id: row.id, name: row.name ?? "", email: row.email ?? "" }))
      : [],
  };
}
/**
 * Scholarship dashboard for one resolved scope (ADR-132). The event path lists the event's
 * scholarships and applied discounts and offers only its active participants; the annual path reads
 * the year's `event_id IS NULL` rows only. The caller resolves the scope, so there is no active-year or clock default here.
 */
export async function getAdminScholarshipsPage(orgId: string, scope: PaymentReadScope) {
  const { year, eventId } = scope;
  const profileFields = { id: profiles.id, name: profiles.name, email: profiles.email };
  const [rows, members, discounts, stats] = await Promise.all([
    dbAdmin
      .select({
        id: scholarships.id,
        userId: scholarships.userId,
        eventId: scholarships.eventId,
        promoCode: scholarships.promoCode,
        discountAmount: scholarships.discountAmount,
        reason: scholarships.reason,
        status: scholarships.status,
        year: scholarships.year,
        usedAt: scholarships.usedAt,
        createdAt: scholarships.createdAt,
        profile: profileFields,
      })
      .from(scholarships)
      .leftJoin(profiles, and(eq(profiles.id, scholarships.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(scholarships.orgId, orgId),
          eventId ? eq(scholarships.eventId, eventId) : and(eq(scholarships.year, year), isNull(scholarships.eventId)),
        ),
      )
      .orderBy(desc(scholarships.createdAt)),
    eventId
      ? dbAdmin
          .select(profileFields)
          .from(profiles)
          .innerJoin(
            eventParticipations,
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, eventId),
              eq(eventParticipations.profileId, profiles.id),
            ),
          )
          .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")))
          .orderBy(asc(profiles.name))
      : dbAdmin
          .select(profileFields)
          .from(profiles)
          .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")))
          .orderBy(asc(profiles.name)),
    dbAdmin
      .select({
        id: duesPayments.id,
        discount: duesPayments.discount,
        description: duesPayments.description,
        createdAt: duesPayments.createdAt,
        profile: profileFields,
      })
      .from(duesPayments)
      .leftJoin(profiles, and(eq(profiles.id, duesPayments.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(duesPayments.orgId, orgId),
          eventId ? eq(duesPayments.eventId, eventId) : and(eq(duesPayments.year, year), isNull(duesPayments.eventId)),
          gt(duesPayments.discount, "0"),
        ),
      )
      .orderBy(desc(duesPayments.createdAt)),
    getScholarshipStats(orgId, scope),
  ]);
  const ids = new Set(rows.map((row) => row.userId));
  const paymentLookup = await tryUsersWithSucceededPayment(
    dbAdmin,
    rows.filter((row) => row.status === "assigned").map((row) => row.userId),
    orgId,
  );
  return {
    year,
    eventId: eventId ?? null,
    scholarships: rows,
    availableMembers: members.filter((row) => !ids.has(row.id)),
    usersWithSucceededPayment: [...paymentLookup.users],
    paymentLookupErrorMessage: paymentLookup.errorMessage,
    discountsApplied: discounts,
    stats,
  };
}
