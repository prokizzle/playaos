import { getEventParticipationSummary } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  duesPayments,
  duesSummary,
  eventUserPaymentStatus,
  memberCampYears,
  memberDuesStatus,
  payments,
} from "@playa-os/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * Dashboard counts whose source differs by path (ADR-132). The annual path keeps the year-keyed
 * views unchanged; the event path reads the event's own participation and dues lines, never
 * another event of the same year. Callers have already admitted an org admin: dbAdmin bypasses RLS.
 */

export interface ScopedDues {
  totalCollected: number;
  unpaidMembers: number;
}

export interface ScopedCrew {
  confirmedBuildWeek: number;
  strikeCrewCount: number;
  /** The event's confirmed, attending participants; null on the annual path. */
  attending: number | null;
}

/**
 * Collected money and unpaid members.
 *
 * On the event path collected money is every successful, non-refunded dues line keyed to the event,
 * whoever paid it: a processor such as Givebutter can attribute an event's dues to a profile with no
 * participation, and `event_user_payment_status` (participants only) would drop it. "Unpaid" still
 * counts confirmed participants who have not paid in full, from that view.
 */
export async function scopedDues(orgId: string, scope: RenderableEventScope): Promise<ScopedDues> {
  if (scope.kind === "event") {
    const [[collected], [unpaid]] = await Promise.all([
      dbAdmin
        .select({ total: sql<string | null>`sum(${duesPayments.total})` })
        .from(duesPayments)
        .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, duesPayments.orgId)))
        .where(
          and(
            eq(duesPayments.orgId, orgId),
            eq(duesPayments.eventId, scope.event.id),
            eq(duesPayments.refunded, false),
            eq(payments.paymentStatus, "succeeded"),
            isNull(payments.refundedAt),
          ),
        ),
      dbAdmin
        .select({
          count: sql<number>`count(*) filter (where ${eventUserPaymentStatus.participationStatus} = 'confirmed' and ${eventUserPaymentStatus.paymentStatus} <> 'paid')`,
        })
        .from(eventUserPaymentStatus)
        .where(and(eq(eventUserPaymentStatus.orgId, orgId), eq(eventUserPaymentStatus.eventId, scope.event.id))),
    ]);
    return { totalCollected: Number(collected?.total ?? 0), unpaidMembers: Number(unpaid?.count ?? 0) };
  }

  const year = scope.year;
  const [duesRows, [unpaidRow]] = await Promise.all([
    dbAdmin
      .select({ totalCollected: duesSummary.totalCollected })
      .from(duesSummary)
      .where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId))),
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(memberDuesStatus)
      .where(
        and(
          eq(memberDuesStatus.hasPaidBaseDues, false),
          eq(memberDuesStatus.orgId, orgId),
          eq(memberDuesStatus.year, year),
        ),
      ),
  ]);
  return {
    totalCollected: duesRows.reduce((sum, row) => sum + Number(row.totalCollected ?? 0), 0),
    unpaidMembers: Number(unpaidRow?.count ?? 0),
  };
}

/** Build-week and strike crew, plus the event's attending participants. */
export async function scopedCrew(orgId: string, scope: RenderableEventScope): Promise<ScopedCrew> {
  if (scope.kind === "event") {
    const summary = await getEventParticipationSummary(orgId, scope.event.id);
    return {
      confirmedBuildWeek: Number(summary?.confirmedBuildCrew ?? 0),
      strikeCrewCount: Number(summary?.confirmedStrikeCrew ?? 0),
      attending: Number(summary?.attendingParticipants ?? 0),
    };
  }

  const year = scope.year;
  const [[buildWeekRow], [strikeRow]] = await Promise.all([
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(memberCampYears)
      .where(
        and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isBuildWeek, true)),
      ),
    dbAdmin
      .select({ count: sql<number>`count(*)` })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year), eq(memberCampYears.isStrike, true))),
  ]);
  return {
    confirmedBuildWeek: Number(buildWeekRow?.count ?? 0),
    strikeCrewCount: Number(strikeRow?.count ?? 0),
    attending: null,
  };
}
