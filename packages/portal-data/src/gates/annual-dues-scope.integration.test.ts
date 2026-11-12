// @vitest-environment node

/**
 * Runtime check for the gates' dues read in the annual scope (playa-0i3qp.11.123).
 *
 * member_dues_status pins every row to the org's latest active camp year. The single-member gate
 * read it by year, so for any other annual year it found no row and showed dues as unpaid, while the
 * bulk readiness read (annualDuesLinesFor) reported that year's real flags. It now reads the scope
 * year's annual dues lines through getAnnualMemberDuesStatus.
 */

import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fetchAllMemberReadiness } from "./bulk";
import { checkAllGates, type GateResult } from "./index";
import { fetchGateCheckInput } from "./server";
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

/** A finalized year with no event: the annual scope under test. */
const PAST = 2091;
/** The org's latest active year, the only one member_dues_status carries. */
const ACTIVE = 2092;
const ids = {
  org: randomUUID(),
  /** Paid base dues for PAST only. */
  pastPayer: randomUUID(),
  /** Paid base dues for ACTIVE only. */
  activePayer: randomUUID(),
  pastPayment: randomUUID(),
  activePayment: randomUUID(),
};

function duesStatus(result: GateResult) {
  return result.requirements.find((requirement) => requirement.id === "dues")?.status ?? null;
}

describe.skipIf(!client)("gates dues read in a non-active annual year (playa-0i3qp.11.123)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Gates annual dues', ${`gates-dues-${ids.org}`})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES
        (${ids.org}, ${PAST}, 'finalized'),
        (${ids.org}, ${ACTIVE}, 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, referral_code, role, status) VALUES
        (${ids.pastPayer}, ${ids.org}, 'Pat', ${ids.pastPayer.slice(0, 12)}, 'member', 'active'),
        (${ids.activePayer}, ${ids.org}, 'Ace', ${ids.activePayer.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.pastPayment}, ${ids.org}, ${ids.pastPayer}, 300, 'succeeded', ${`${PAST}-04-01T12:00:00Z`}, 'card'),
        (${ids.activePayment}, ${ids.org}, ${ids.activePayer}, 300, 'succeeded', ${`${ACTIVE}-04-01T12:00:00Z`}, 'card')`;
      await tx`INSERT INTO public.dues_payments (org_id, payment_id, user_id, description, price, total, dues_type, year) VALUES
        (${ids.org}, ${ids.pastPayment}, ${ids.pastPayer}, 'Past dues', 300, 300, 'base_dues', ${PAST}),
        (${ids.org}, ${ids.activePayment}, ${ids.activePayer}, 'Active dues', 300, 300, 'base_dues', ${ACTIVE})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  const pastScope = { kind: "annual", year: PAST } as const;

  it("counts dues paid for the annual year, which the active-year view has no row for", async () => {
    expect((await fetchGateCheckInput(ids.pastPayer, ids.org, pastScope)).hasPaidBaseDues).toBe(true);
  });

  it("does not count dues paid only for the active year", async () => {
    expect((await fetchGateCheckInput(ids.activePayer, ids.org, pastScope)).hasPaidBaseDues).not.toBe(true);
  });

  it("agrees with the bulk annual readiness read", async () => {
    const rows = await fetchAllMemberReadiness(ids.org, PAST);
    for (const profileId of [ids.pastPayer, ids.activePayer]) {
      const single = checkAllGates(await fetchGateCheckInput(profileId, ids.org, pastScope));
      const bulkRow = rows.find((row) => row.id === profileId);
      if (!bulkRow) throw new Error(`no readiness row for ${profileId}`);
      expect({ profileId, single: duesStatus(single.active) }).toEqual({
        profileId,
        single: duesStatus(bulkRow.gateResults.active),
      });
    }
  });
});
