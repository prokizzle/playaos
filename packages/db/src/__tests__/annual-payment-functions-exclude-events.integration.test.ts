// @vitest-environment node

/**
 * Runtime check that the annual ledger functions ignore event rows (playa-0i3qp.29).
 *
 * Backfilled event fee assignments and dues lines keep their year as provenance (ADR-132), so a
 * year-keyed sum would count an event's dues toward the annual balance too. The functions now key
 * on `event_id IS NULL`. Only Postgres can show that: a year carrying both annual and event rows
 * must read the annual rows in get_amount_owed / get_amount_paid / get_payment_status and in
 * user_payment_status, while event_user_payment_status still reads the event rows.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  participation: randomUUID(),
  annualTier: randomUUID(),
  eventTier: randomUUID(),
  annualPayment: randomUUID(),
  eventPayment: randomUUID(),
};

describe.skipIf(!client)("annual payment functions exclude event rows (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Annual excludes events', ${`annual-excl-${ids.org}`})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${ids.event}, ${ids.org}, 'burn-2038', 'Burn 2038', 'published', '2038-08-30', '2038-09-06', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.participation}, ${ids.org}, ${ids.event}, ${ids.member}, 'confirmed', 'attending')`;
      // The event tier and assignment keep the year as provenance, as the 20261030150000 backfill does.
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.annualTier}, ${ids.org}, NULL, 'base_dues', 'Annual dues', 300, ${YEAR}),
        (${ids.eventTier}, ${ids.org}, ${ids.event}, 'base_dues', 'Event dues', 500, ${YEAR})`;
      await tx`INSERT INTO public.fee_assignments (org_id, event_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.org}, NULL, ${ids.member}, ${YEAR}, ${ids.annualTier}, 'base'),
        (${ids.org}, ${ids.event}, ${ids.member}, ${YEAR}, ${ids.eventTier}, 'base')`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.annualPayment}, ${ids.org}, ${ids.member}, 100, 'succeeded', '2038-04-01T12:00:00Z', 'card'),
        (${ids.eventPayment}, ${ids.org}, ${ids.member}, 500, 'succeeded', '2038-04-02T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments
        (org_id, event_id, payment_id, user_id, description, price, total, dues_type, year) VALUES
        (${ids.org}, NULL, ${ids.annualPayment}, ${ids.member}, 'Annual dues', 100, 100, 'base_dues', ${YEAR}),
        (${ids.org}, ${ids.event}, ${ids.eventPayment}, ${ids.member}, 'Event dues', 500, 500, 'base_dues', ${YEAR})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("counts only annual rows in the ledger functions", async () => {
    if (!client) throw new Error("unreachable");
    const [row] = await client`
      SELECT public.get_amount_owed(${ids.member}::uuid, ${YEAR}::int)::text AS owed,
             public.get_amount_paid(${ids.member}::uuid, ${YEAR}::int)::text AS paid,
             public.get_payment_status(${ids.member}::uuid, ${YEAR}::int) AS status`;
    // With the event rows counted, owed would be 800 and paid 600.
    expect(row).toEqual({ owed: "300.00", paid: "100.00", status: "partial" });
  });

  it("counts only annual rows in user_payment_status", async () => {
    if (!client) throw new Error("unreachable");
    const rows = await client`
      SELECT amount_owed::text AS owed, amount_paid::text AS paid, payment_status AS status
      FROM public.user_payment_status WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(rows.map((row) => ({ ...row }))).toEqual([{ owed: "300.00", paid: "100.00", status: "partial" }]);
  });

  it("still reads the event rows in event_user_payment_status", async () => {
    if (!client) throw new Error("unreachable");
    const rows = await client`
      SELECT amount_owed::text AS owed, amount_paid::text AS paid, payment_status AS status
      FROM public.event_user_payment_status
      WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND user_id = ${ids.member}`;
    expect(rows.map((row) => ({ ...row }))).toEqual([{ owed: "500.00", paid: "500.00", status: "paid" }]);
  });
});
