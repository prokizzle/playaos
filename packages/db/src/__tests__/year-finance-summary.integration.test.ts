// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getCampYearFinanceSummary } from "../queries/camp-year-finance-summary";
import { getCampYearLedger } from "../queries/camp-year-ledger";
import { getEventFinanceSummary } from "../queries/event-finance-summary";
import { getAnnualYearFinanceSummary } from "../queries/finance-summary";
import { randomUUID } from "node:crypto";

// playa-0i3qp.11.3.22: annual-only, whole-camp-year and single-event bookkeeping rollups against
// the real event finance views, with one annual and two same-year event dues lines and budget rows.
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_YEAR_FINANCE_SUMMARY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_YEAR_FINANCE_SUMMARY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherYearEvent: randomUUID(),
  undatedEvent: randomUUID(),
  payment: randomUUID(),
  yearVendor: randomUUID(),
  lastYearVendor: randomUUID(),
};

describe.skipIf(!client)("year finance summaries", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Year Finance Org', ${`year-finance-${ids.org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main', 'Main Event', 'published', '2038-08-20', '2038-09-05', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional', 'Regional Event', 'published', '2038-05-01', '2038-05-03', 'UTC'),
        (${ids.otherYearEvent}, ${ids.org}, 'next', 'Next Year Event', 'published', '2039-08-20', '2039-09-05', 'UTC'),
        (${ids.undatedEvent}, ${ids.org}, 'undated', 'Undated Event', 'draft', NULL, NULL, 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, last_name, referral_code, role, status) VALUES
        (${ids.member}, ${ids.org}, 'Year', 'Payer', ${ids.member.slice(0, 12)}, 'member', 'active')`;
      // Same-named base_dues tiers: one annual, one per event. dues_summary would join every
      // same-year base_dues line to each of them.
      await tx`INSERT INTO public.fee_tiers (org_id, event_id, year, name, display_name, amount) VALUES
        (${ids.org}, NULL, ${YEAR}, 'base_dues', 'Annual base', 100),
        (${ids.org}, ${ids.mainEvent}, ${YEAR}, 'base_dues', 'Main base', 300),
        (${ids.org}, ${ids.regionalEvent}, ${YEAR}, 'base_dues', 'Regional base', 50),
        (${ids.org}, ${ids.otherYearEvent}, 2039, 'base_dues', 'Next base', 999)`;
      await tx`INSERT INTO public.payments (id, org_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.payment}, ${ids.org}, 1449, 'succeeded', '2038-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments (org_id, event_id, payment_id, user_id, paid_by_user_id, description, price, total, dues_type, year) VALUES
        (${ids.org}, NULL, ${ids.payment}, ${ids.member}, ${ids.member}, 'Annual dues', 100, 100, 'base_dues', ${YEAR}),
        (${ids.org}, ${ids.mainEvent}, ${ids.payment}, ${ids.member}, ${ids.member}, 'Main dues', 300, 300, 'base_dues', ${YEAR}),
        (${ids.org}, ${ids.regionalEvent}, ${ids.payment}, ${ids.member}, ${ids.member}, 'Regional dues', 50, 50, 'base_dues', NULL),
        (${ids.org}, ${ids.otherYearEvent}, ${ids.payment}, ${ids.member}, ${ids.member}, 'Next dues', 999, 999, 'base_dues', 2039)`;
      // Event dues lines are written with no year (playa-0i3qp.11.3.23); this one was refunded.
      await tx`INSERT INTO public.dues_payments (org_id, event_id, payment_id, user_id, paid_by_user_id, description, price, total, dues_type, year, refunded) VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.payment}, ${ids.member}, ${ids.member}, 'Main refund', 25, 25, 'base_dues', NULL, true)`;
      await tx`INSERT INTO public.budget_items (org_id, event_id, year, description, estimated_amount, actual_amount) VALUES
        (${ids.org}, NULL, ${YEAR}, 'Annual storage', 1000, 400),
        (${ids.org}, ${ids.mainEvent}, ${YEAR}, 'Main shade', 2000, 1500),
        (${ids.org}, ${ids.regionalEvent}, NULL, 'Regional sound', 500, 100)`;
      // A vendor of the year paid annually and by the main event; last year's vendor paid by the
      // regional event (counted) and, annually, in its own year (not counted).
      await tx`INSERT INTO public.vendors (id, org_id, name, year) VALUES
        (${ids.yearVendor}, ${ids.org}, 'Year vendor', ${YEAR}),
        (${ids.lastYearVendor}, ${ids.org}, 'Last year vendor', ${YEAR - 1})`;
      await tx`INSERT INTO public.vendor_payments (org_id, vendor_id, event_id, amount, status) VALUES
        (${ids.org}, ${ids.yearVendor}, NULL, 70, 'paid'),
        (${ids.org}, ${ids.yearVendor}, ${ids.mainEvent}, 30, 'paid'),
        (${ids.org}, ${ids.yearVendor}, ${ids.mainEvent}, 15, 'pending'),
        (${ids.org}, ${ids.lastYearVendor}, ${ids.regionalEvent}, 40, 'paid'),
        (${ids.org}, ${ids.lastYearVendor}, NULL, 999, 'paid')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.budget_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.vendor_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.vendors WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("annual-only counts only rows with no event", async () => {
    const summary = await getAnnualYearFinanceSummary(ids.org, YEAR);

    expect(summary).toMatchObject({ revenue: 100, paymentCount: 1, budgetTotal: 1000, budgetSpent: 400 });
  });

  it("a single event counts only that event's rows", async () => {
    const summary = await getEventFinanceSummary(ids.org, ids.mainEvent);

    expect(summary).toMatchObject({ duesCollected: "300.00", duesPaymentCount: 1 });
    expect(Number(summary?.budgeted)).toBe(2000);
  });

  it("the whole camp year counts annual rows and both same-year events once each", async () => {
    const summary = await getCampYearFinanceSummary(ids.org, YEAR);

    expect(summary.revenue).toBe(450);
    // The three same-year dues lines share one checkout: paymentCount counts payments, not lines.
    expect(summary.paymentCount).toBe(1);
    // The regional budget row has no year; it is the event's by its event_id.
    expect(summary.budgetTotal).toBe(3500);
    expect(summary.budgetSpent).toBe(2000);
    expect([...summary.eventIds].sort()).toEqual([ids.mainEvent, ids.regionalEvent].sort());
    expect(summary.eventsWithoutYear).toEqual([{ id: ids.undatedEvent, name: "Undated Event" }]);
  });

  it("the export's ledger covers the camp year once each and reconciles with every summary total", async () => {
    const [ledger, summary] = await Promise.all([
      getCampYearLedger(ids.org, YEAR),
      getCampYearFinanceSummary(ids.org, YEAR),
    ]);
    const sum = (values: (string | null)[]) => values.reduce((total, value) => total + Number(value ?? 0), 0);

    expect(ledger.duesLines.map((line) => line.description).sort()).toEqual(
      ["Annual dues", "Main dues", "Main refund", "Regional dues"].sort(),
    );
    expect(ledger.duesLines.filter((line) => !line.collected).map((line) => line.description)).toEqual(["Main refund"]);
    expect(sum(ledger.duesLines.filter((line) => line.collected).map((line) => line.total))).toBe(summary.revenue);

    // The regional budget row has no year: it is in the year by its event.
    expect(ledger.budgetLines.map((line) => line.description).sort()).toEqual(
      ["Annual storage", "Main shade", "Regional sound"].sort(),
    );
    expect(sum(ledger.budgetLines.map((line) => line.estimatedAmount))).toBe(summary.budgetTotal);
    expect(sum(ledger.budgetLines.map((line) => line.actualAmount))).toBe(summary.budgetSpent);

    const paid = ledger.vendorPayments.filter((row) => row.status === "paid");
    expect(paid.map((row) => Number(row.amount)).sort((a, b) => a - b)).toEqual([30, 40, 70]);
    expect(sum(paid.map((row) => row.amount))).toBe(summary.vendorPaid);
    expect(ledger.vendors.map((vendor) => vendor.name)).toEqual(["Last year vendor", "Year vendor"]);
    expect(ledger.vendors).toHaveLength(summary.vendorCount);
    expect(ledger.events.map((event) => event.name).sort()).toEqual(["Main Event", "Regional Event"]);
  });
});
