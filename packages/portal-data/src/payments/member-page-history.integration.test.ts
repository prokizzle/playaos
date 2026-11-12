// @vitest-environment node

/**
 * playa-0i3qp.11.100: a member's annual payment history, against an isolated local Postgres. A
 * payment has no year of its own, so the annual path lists the payments with an annual dues line of
 * the year plus the payments with no dues line at all (a donation). A payment whose line belongs to
 * an event, or to another year, is not listed.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getMemberPaymentsPage } from "./member-page";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2044;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  annualPayment: randomUUID(),
  donation: randomUUID(),
  eventPayment: randomUUID(),
  otherYearPayment: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!client)("member annual payment history (playa-0i3qp.11.100)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Payment history', ${`pay-history-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${ids.event}, ${ids.org}, ${`e-${ids.event}`}, 'Main burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_date) VALUES
        (${ids.annualPayment}, ${ids.org}, ${ids.member}, 100, 'succeeded', ${`${YEAR}-03-01T00:00:00Z`}),
        (${ids.donation}, ${ids.org}, ${ids.member}, 25, 'succeeded', ${`${YEAR}-03-02T00:00:00Z`}),
        (${ids.eventPayment}, ${ids.org}, ${ids.member}, 200, 'succeeded', ${`${YEAR}-03-03T00:00:00Z`}),
        (${ids.otherYearPayment}, ${ids.org}, ${ids.member}, 50, 'succeeded', ${`${YEAR - 1}-03-04T00:00:00Z`})`;
      await tx`INSERT INTO public.dues_payments
        (org_id, payment_id, user_id, description, price, total, year, event_id) VALUES
        (${ids.org}, ${ids.annualPayment}, ${ids.member}, 'Base dues', 100, 100, ${YEAR}, NULL),
        (${ids.org}, ${ids.eventPayment}, ${ids.member}, 'Event dues', 200, 200, ${YEAR}, ${ids.event}),
        (${ids.org}, ${ids.otherYearPayment}, ${ids.member}, 'Last year dues', 50, 50, ${YEAR - 1}, NULL)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("lists the year's annual payments and a donation with no dues line, not an event's or another year's", async () => {
    const page = await getMemberPaymentsPage({ orgId: ids.org, profileId: ids.member, scope: { year: YEAR } });
    expect(page.payments.map((payment) => payment.id).sort()).toEqual([ids.annualPayment, ids.donation].sort());
  });
});
