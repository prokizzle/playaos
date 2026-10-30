import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, duesSummary, eventParticipations, payments, profiles, scholarships } from "@playa-os/db/schema";
import { and, asc, desc, eq, gt, inArray, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { getActiveCampYear } from "../queries/active-year";
import { getScholarshipStats } from "../scholarships/admin-read";
import { getUnmatchedRefunds } from "./admin";
import { tryUsersWithSucceededPayment } from "./succeeded-payments";
export async function getAdminPaymentsPage(orgId: string, requestedYear?: number) {
  const year = requestedYear ?? (await getActiveCampYear(orgId));
  const payer = alias(profiles, "payment_payer");
  const [transactions, summary, unmatchedRefunds, memberProfiles] = await Promise.all([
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
      .where(and(eq(duesPayments.orgId, orgId), eq(duesPayments.year, year), ne(duesPayments.duesType, "other")))
      .orderBy(desc(duesPayments.createdAt)),
    dbAdmin
      .select({
        duesType: duesSummary.duesType,
        displayName: duesSummary.displayName,
        paymentCount: duesSummary.paymentCount,
        totalCollected: duesSummary.totalCollected,
      })
      .from(duesSummary)
      .where(and(eq(duesSummary.orgId, orgId), eq(duesSummary.year, year))),
    getUnmatchedRefunds(orgId),
    dbAdmin
      .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.status, ["active", "inactive", "pending"])))
      .orderBy(asc(profiles.name)),
  ]);
  return {
    year,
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
      .filter((row) => row.status === "active")
      .map((row) => ({ id: row.id, name: row.name ?? "", email: row.email ?? "", balance: 0 })),
    membersForRefund: unmatchedRefunds.length
      ? memberProfiles.map((row) => ({ id: row.id, name: row.name ?? "", email: row.email ?? "" }))
      : [],
  };
}
export async function getAdminScholarshipsPage(orgId: string, requestedYear?: number, eventId?: string) {
  const year = requestedYear ?? (await getActiveCampYear(orgId));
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
        and(eq(scholarships.orgId, orgId), eventId ? eq(scholarships.eventId, eventId) : eq(scholarships.year, year)),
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
          eventId ? eq(duesPayments.eventId, eventId) : eq(duesPayments.year, year),
          gt(duesPayments.discount, "0"),
        ),
      )
      .orderBy(desc(duesPayments.createdAt)),
    getScholarshipStats(orgId, year, eventId),
  ]);
  const ids = new Set(rows.map((row) => row.userId));
  const paymentLookup = await tryUsersWithSucceededPayment(
    dbAdmin,
    rows.filter((row) => row.status === "assigned").map((row) => row.userId),
    orgId,
  );
  return {
    year,
    scholarships: rows,
    availableMembers: members.filter((row) => !ids.has(row.id)),
    usersWithSucceededPayment: [...paymentLookup.users],
    paymentLookupErrorMessage: paymentLookup.errorMessage,
    discountsApplied: discounts,
    stats,
  };
}
