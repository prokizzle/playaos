// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import {
  getEventBuildWeekHeadcount,
  getEventSapSummary,
  getEventStrikeCrewHeadcount,
  getEventTicketGaps,
  getEventUserPaymentBreakdown,
  getEventUserPaymentStatus,
} from "../queries/event-reports";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ANNUAL_REPORT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ANNUAL_REPORT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  both: randomUUID(),
  builder: randomUUID(),
  declined: randomUUID(),
  outsider: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherEvent: randomUUID(),
  bothMain: randomUUID(),
  bothRegional: randomUUID(),
  builderMain: randomUUID(),
  declinedMain: randomUUID(),
  outsiderOther: randomUUID(),
  mainTier: randomUUID(),
  addonTier: randomUUID(),
  regionalTier: randomUUID(),
  payment: randomUUID(),
};

describe.skipIf(!client)("event annual report replacements", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.sap_assignments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.sap_allocations WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.dues_payments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.payments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.fee_assignments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.applications WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("keeps same-year event tickets, dues, passes and crew windows separate", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Annual Reports', ${`event-annual-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Annual', ${`event-annual-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', '2037-09-01', '2037-09-07', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', '2037-06-01', '2037-06-03', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Event', 'published', '2037-09-01', '2037-09-07', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, email, first_name, role, status) VALUES
        (${ids.both}, ${ids.org}, ${ids.both.slice(0, 12)}, ${`${ids.both}@events.invalid`}, 'Both', 'member', 'active'),
        (${ids.builder}, ${ids.org}, ${ids.builder.slice(0, 12)}, ${`${ids.builder}@events.invalid`}, 'Builder', 'member', 'active'),
        (${ids.declined}, ${ids.org}, ${ids.declined.slice(0, 12)}, ${`${ids.declined}@events.invalid`}, 'Declined', 'member', 'active'),
        (${ids.outsider}, ${ids.otherOrg}, ${ids.outsider.slice(0, 12)}, ${`${ids.outsider}@events.invalid`}, 'Outsider', 'member', 'active')`;
      await tx`INSERT INTO public.event_participations
        (id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date) VALUES
        (${ids.bothMain}, ${ids.org}, ${ids.mainEvent}, ${ids.both}, 'confirmed', 'attending', '2037-08-28', '2037-09-09'),
        (${ids.bothRegional}, ${ids.org}, ${ids.regionalEvent}, ${ids.both}, 'confirmed', 'attending', '2037-06-01', '2037-06-03'),
        (${ids.builderMain}, ${ids.org}, ${ids.mainEvent}, ${ids.builder}, 'confirmed', 'attending', '2037-09-01', '2037-09-07'),
        (${ids.declinedMain}, ${ids.org}, ${ids.mainEvent}, ${ids.declined}, 'confirmed', 'not_attending', '2037-08-20', '2037-09-10'),
        (${ids.outsiderOther}, ${ids.otherOrg}, ${ids.otherEvent}, ${ids.outsider}, 'confirmed', 'attending', '2037-08-20', '2037-09-10')`;
      await tx`INSERT INTO public.camp_participation_details
        (org_id, event_id, participation_id, ticket_status, is_build_crew, is_strike_crew, build_arrival_date) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.bothMain}, 'have_ticket', false, false, NULL),
        (${ids.org}, ${ids.mainEvent}, ${ids.builderMain}, 'need_ticket', true, false, '2037-08-25'),
        (${ids.org}, ${ids.mainEvent}, ${ids.declinedMain}, 'need_ticket', true, true, NULL),
        (${ids.otherOrg}, ${ids.otherEvent}, ${ids.outsiderOther}, 'need_ticket', true, true, NULL)`;
      await tx`INSERT INTO public.applications (org_id, event_id, year, user_id, status) VALUES
        (${ids.org}, ${ids.mainEvent}, 2037, ${ids.builder}, 'approved')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.mainTier}, ${ids.org}, ${ids.mainEvent}, 'base_dues', 'Main dues', 100, 2037),
        (${ids.addonTier}, ${ids.org}, ${ids.mainEvent}, 'kitchen_addon', 'Kitchen add-on', 20, 2037),
        (${ids.regionalTier}, ${ids.org}, ${ids.regionalEvent}, 'base_dues', 'Regional dues', 40, 2037)`;
      await tx`INSERT INTO public.fee_assignments (org_id, event_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.both}, 2037, ${ids.mainTier}, 'base'),
        (${ids.org}, ${ids.regionalEvent}, ${ids.both}, 2037, ${ids.regionalTier}, 'base'),
        (${ids.org}, ${ids.mainEvent}, ${ids.builder}, 2037, ${ids.mainTier}, 'base'),
        (${ids.org}, ${ids.mainEvent}, ${ids.builder}, 2037, ${ids.addonTier}, 'addon')`;
      await tx`INSERT INTO public.payments (id, org_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.payment}, ${ids.org}, 160, 'succeeded', '2037-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments
        (org_id, event_id, payment_id, user_id, description, price, total, dues_type, year, refunded) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.payment}, ${ids.both}, 'Main dues', 100, 100, 'base_dues', 2037, false),
        (${ids.org}, ${ids.regionalEvent}, ${ids.payment}, ${ids.both}, 'Regional dues', 10, 10, 'base_dues', 2037, false),
        (${ids.org}, ${ids.regionalEvent}, ${ids.payment}, ${ids.both}, 'Refunded regional dues', 30, 30, 'base_dues', 2037, true),
        (${ids.org}, ${ids.mainEvent}, ${ids.payment}, ${ids.builder}, 'Donation', 5, 5, 'donation', 2037, false),
        (${ids.org}, ${ids.mainEvent}, ${ids.payment}, ${ids.builder}, 'Supporter dues', 15, 15, 'supporter_dues', 2037, false)`;
      await tx`INSERT INTO public.sap_allocations (org_id, event_id, total_allocated) VALUES
        (${ids.org}, ${ids.mainEvent}, 2),
        (${ids.otherOrg}, ${ids.otherEvent}, 9)`;
      await tx`INSERT INTO public.sap_assignments (org_id, event_id, user_id, vehicle_description) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.both}, 'Truck'),
        (${ids.otherOrg}, ${ids.otherEvent}, ${ids.outsider}, 'Van')`;
    });

    await expect(getEventTicketGaps(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        userId: ids.builder,
        ticketStatus: "need_ticket",
        applicationStatus: "approved",
      }),
    ]);
    await expect(getEventTicketGaps(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.regionalEvent, userId: ids.both, ticketStatus: null }),
    ]);
    await expect(getEventTicketGaps(ids.org, ids.otherEvent)).resolves.toEqual([]);

    const mainBreakdown = await getEventUserPaymentBreakdown(ids.org, ids.mainEvent);
    expect(mainBreakdown.filter((row) => row.userId !== ids.declined)).toEqual([
      expect.objectContaining({ userId: ids.both, baseDuesOwed: "100.00", addonDuesOwed: "0", baseDuesPaid: "100.00" }),
      expect.objectContaining({
        userId: ids.builder,
        baseDuesOwed: "100.00",
        addonDuesOwed: "20.00",
        baseDuesPaid: "15.00",
        donationsPaid: "5.00",
      }),
    ]);
    await expect(getEventUserPaymentBreakdown(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ userId: ids.both, baseDuesOwed: "40.00", baseDuesPaid: "10.00" }),
    ]);

    const mainStatus = await getEventUserPaymentStatus(ids.org, ids.mainEvent);
    expect(mainStatus).toEqual([
      expect.objectContaining({ userId: ids.both, amountOwed: "100.00", amountPaid: "100.00", paymentStatus: "paid" }),
      expect.objectContaining({
        userId: ids.builder,
        amountOwed: "120.00",
        amountPaid: "20.00",
        paymentStatus: "partial",
      }),
      expect.objectContaining({ userId: ids.declined, amountOwed: null, amountPaid: "0", paymentStatus: "unpaid" }),
    ]);
    await expect(getEventUserPaymentStatus(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({
        userId: ids.both,
        amountOwed: "40.00",
        amountPaid: "10.00",
        balance: "30.00",
        paymentStatus: "partial",
      }),
    ]);
    await expect(getEventUserPaymentStatus(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventSapSummary(ids.org, ids.mainEvent)).resolves.toEqual(
      expect.objectContaining({
        totalAllocated: 2,
        assignedCount: 1,
        remaining: 1,
        assignments: [{ user_id: ids.both, name: "Both", vehicle: "Truck" }],
      }),
    );
    await expect(getEventSapSummary(ids.org, ids.regionalEvent)).resolves.toEqual(
      expect.objectContaining({ totalAllocated: 0, assignedCount: 0, remaining: 0, assignments: [] }),
    );
    await expect(getEventSapSummary(ids.org, ids.otherEvent)).resolves.toBeUndefined();

    await expect(getEventBuildWeekHeadcount(ids.org, ids.mainEvent)).resolves.toEqual(
      expect.objectContaining({ buildWindowCount: 2, confirmedBuildCrew: 1, hasBuildArrival: 1 }),
    );
    await expect(getEventBuildWeekHeadcount(ids.org, ids.regionalEvent)).resolves.toEqual(
      expect.objectContaining({ buildWindowCount: 0, confirmedBuildCrew: 0, hasBuildArrival: 0 }),
    );
    await expect(getEventStrikeCrewHeadcount(ids.org, ids.mainEvent)).resolves.toEqual(
      expect.objectContaining({ strikeCrewCount: 1 }),
    );
    await expect(getEventStrikeCrewHeadcount(ids.org, ids.regionalEvent)).resolves.toEqual(
      expect.objectContaining({ strikeCrewCount: 0 }),
    );

    const [grants] = await client`
      SELECT has_table_privilege('anon', 'public.event_ticket_gaps', 'SELECT') AS anon_tickets,
        has_table_privilege('authenticated', 'public.event_user_payment_breakdown', 'SELECT') AS authenticated_breakdown,
        has_table_privilege('rls_client', 'public.event_user_payment_status', 'SELECT') AS rls_status,
        has_table_privilege('authenticated', 'public.event_sap_summary', 'SELECT') AS authenticated_sap,
        has_table_privilege('anon', 'public.event_build_week_headcount', 'SELECT') AS anon_build,
        has_table_privilege('rls_client', 'public.event_strike_crew_headcount', 'SELECT') AS rls_strike`;
    expect(grants).toEqual({
      anon_tickets: false,
      authenticated_breakdown: false,
      rls_status: false,
      authenticated_sap: false,
      anon_build: false,
      rls_strike: false,
    });
  });
});
