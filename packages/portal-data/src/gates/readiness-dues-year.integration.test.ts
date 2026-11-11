// @vitest-environment node

/**
 * Runtime check for annual readiness dues in a year other than the active one (#2449 review,
 * playa-0i3qp.11.5.8).
 *
 * member_dues_status pins every row to the org's latest active camp year. The annual readiness
 * report joined it for the requested year, so in any other year it matched no one: both paid flags
 * fell back to false and fully paid members showed as owing. The report now reads the year's dues
 * lines through the fragment it shares with getAnnualMemberDuesStatus, so the two cannot drift.
 *
 * Event-attributed lines: the shared fragment keeps member_dues_status's rule and counts them, like
 * getAnnualMemberDuesStatus. ADR-132's annual ledger functions (get_amount_paid, 20261105120000)
 * count only event_id IS NULL lines; aligning the views and both reads with that is separate work.
 */

import { getAnnualMemberDuesStatus } from "@playa-os/db/queries";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fetchAllMemberReadiness } from "./bulk";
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

const PAST = 2036;
const ACTIVE = 2037;
const DUES = "Camp dues paid";
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  paid: randomUUID(),
  eventOnly: randomUUID(),
  unpaid: randomUUID(),
  paidPayment: randomUUID(),
  eventPayment: randomUUID(),
};

describe.skipIf(!client)("annual readiness dues for a non-active year (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Readiness dues year', ${`readiness-dues-${ids.org}`})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES
        (${ids.org}, ${PAST}, 'finalized'),
        (${ids.org}, ${ACTIVE}, 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, referral_code, role, status) VALUES
        (${ids.paid}, ${ids.org}, 'Paid', ${ids.paid.slice(0, 12)}, 'member', 'active'),
        (${ids.eventOnly}, ${ids.org}, 'Event', ${ids.eventOnly.slice(0, 12)}, 'member', 'active'),
        (${ids.unpaid}, ${ids.org}, 'Unpaid', ${ids.unpaid.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${PAST}-08-25`})`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.paidPayment}, ${ids.org}, ${ids.paid}, 300, 'succeeded', '2036-04-01T12:00:00Z', 'card'),
        (${ids.eventPayment}, ${ids.org}, ${ids.eventOnly}, 300, 'succeeded', '2036-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments (org_id, payment_id, user_id, description, price, total, dues_type, year, event_id) VALUES
        (${ids.org}, ${ids.paidPayment}, ${ids.paid}, 'Past dues', 300, 300, 'base_dues', ${PAST}, NULL),
        (${ids.org}, ${ids.eventPayment}, ${ids.eventOnly}, 'Burn dues', 300, 300, 'base_dues', ${PAST}, ${ids.event})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  async function readiness(profileId: string) {
    const member = (await fetchAllMemberReadiness(ids.org, PAST)).find((row) => row.id === profileId);
    if (!member) throw new Error(`no readiness row for ${profileId}`);
    return member;
  }

  it("does not show a member who paid that year's dues as owing", async () => {
    expect((await readiness(ids.paid)).outstandingItems).not.toContain(DUES);
  });

  it("still shows a member with no dues line that year as owing", async () => {
    expect((await readiness(ids.unpaid)).outstandingItems).toContain(DUES);
  });

  it("counts an event-attributed line for that year as paid, like getAnnualMemberDuesStatus", async () => {
    // Follows the current member_dues_status rule; flips to owing when the ledger-alignment follow-up adds event_id IS NULL.
    await expect(getAnnualMemberDuesStatus(ids.org, ids.eventOnly, PAST)).resolves.toMatchObject({
      hasPaidBaseDues: true,
    });
    expect((await readiness(ids.eventOnly)).outstandingItems).not.toContain(DUES);
  });
});
