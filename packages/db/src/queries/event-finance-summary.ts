import { and, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import {
  eventBudgetTotals,
  eventDuesSummary,
  eventParticipationSummary,
  eventVendorPaymentSummary,
} from "../schema/views";
import { eventDuesPaymentIds } from "./finance-summary";

export interface EventFinanceSummary {
  orgId: string;
  eventId: string;
  duesCollected: string;
  duesPaymentCount: number;
  budgeted: string;
  spent: string;
  budgetRemaining: string;
  vendorsWithPayments: number;
  vendorPaid: string;
  vendorOutstanding: string;
  confirmedParticipants: number;
  attendingParticipants: number;
}

/**
 * Read a finance and confirmed participation rollup for one selected event.
 * This uses dbAdmin and bypasses RLS, so server-side callers must authorize an org admin
 * and pass the selected organization and event IDs.
 */
export async function getEventFinanceSummary(orgId: string, eventId: string): Promise<EventFinanceSummary | undefined> {
  const [duesRows, paymentRows, budgetRows, vendorRows, participationRows] = await Promise.all([
    dbAdmin
      .select({ duesCollected: sql<string>`coalesce(sum(${eventDuesSummary.totalCollected}), 0)::text` })
      .from(eventDuesSummary)
      .where(and(eq(eventDuesSummary.orgId, orgId), eq(eventDuesSummary.eventId, eventId))),
    eventDuesPaymentIds(orgId, [eventId]),
    dbAdmin
      .select({
        budgeted: eventBudgetTotals.totalBudget,
        spent: eventBudgetTotals.totalSpent,
        budgetRemaining: eventBudgetTotals.remaining,
      })
      .from(eventBudgetTotals)
      .where(and(eq(eventBudgetTotals.orgId, orgId), eq(eventBudgetTotals.eventId, eventId))),
    dbAdmin
      .select({
        vendorsWithPayments: sql<number>`count(distinct ${eventVendorPaymentSummary.vendorId})::int`,
        vendorPaid: sql<string>`coalesce(sum(${eventVendorPaymentSummary.paidAmount}), 0)::text`,
        vendorOutstanding: sql<string>`coalesce(sum(${eventVendorPaymentSummary.outstandingAmount}), 0)::text`,
      })
      .from(eventVendorPaymentSummary)
      .where(and(eq(eventVendorPaymentSummary.orgId, orgId), eq(eventVendorPaymentSummary.eventId, eventId))),
    dbAdmin
      .select({
        confirmedParticipants: eventParticipationSummary.confirmedParticipants,
        attendingParticipants: eventParticipationSummary.attendingParticipants,
      })
      .from(eventParticipationSummary)
      .where(and(eq(eventParticipationSummary.orgId, orgId), eq(eventParticipationSummary.eventId, eventId))),
  ]);

  const budget = budgetRows[0];
  const participation = participationRows[0];
  if (!budget || !participation) return undefined;

  return {
    orgId,
    eventId,
    ...duesRows[0],
    duesPaymentCount: paymentRows[0]?.paymentIds.length ?? 0,
    ...budget,
    ...vendorRows[0],
    ...participation,
  };
}
