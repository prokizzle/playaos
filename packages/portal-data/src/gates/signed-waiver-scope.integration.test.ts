// @vitest-environment node

/**
 * Runtime check for the gates' signed-waiver read in the annual scope (playa-0i3qp.11.122).
 *
 * The annual scope, which only arises for a year with no event, reads that year's event-less
 * waivers, as the bulk readiness read already did. Before this fix the single-member read matched
 * by year alone, so an event's waiver whose year fell in an event-less year counted for the annual
 * gate while the bulk list did not count it.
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

/** No event starts in this year, so it resolves to the annual scope. */
const ANNUAL_YEAR = 2094;
const ids = {
  org: randomUUID(),
  laterEvent: randomUUID(),
  /** The year's event-less waiver. */
  annualWaiver: randomUUID(),
  /** An event's waiver whose year is the annual year. */
  strayWaiver: randomUUID(),
  /** Signed the year's event-less waiver. */
  annualSigner: randomUUID(),
  /** Signed only the event's waiver stamped with the annual year. */
  straySigner: randomUUID(),
};

function waiverStatus(result: GateResult) {
  return result.requirements.find((requirement) => requirement.id === "waiver")?.status ?? null;
}

describe.skipIf(!client)("gates signed-waiver read in the annual scope (playa-0i3qp.11.122)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Gates waiver scope', ${`gates-waiver-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, referral_code, role, status) VALUES
        (${ids.annualSigner}, ${ids.org}, 'Ann', ${ids.annualSigner.slice(0, 12)}, 'member', 'active'),
        (${ids.straySigner}, ${ids.org}, 'Sam', ${ids.straySigner.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${ids.laterEvent}, ${ids.org}, ${`later-${ids.laterEvent}`}, 'Later', ${`${ANNUAL_YEAR + 1}-08-25`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.laterEvent}, ${ids.straySigner}, 'confirmed')`;
      await tx`INSERT INTO public.documents
        (id, org_id, event_id, name, document_type, year, is_active, published_at, requires_esignature) VALUES
        (${ids.annualWaiver}, ${ids.org}, NULL, 'Annual waiver', 'waiver', ${ANNUAL_YEAR}, true, now(), true),
        (${ids.strayWaiver}, ${ids.org}, ${ids.laterEvent}, 'Event waiver', 'waiver', ${ANNUAL_YEAR}, true, now(), true)`;
      await tx`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name) VALUES
        (${ids.org}, ${ids.annualWaiver}, ${ids.annualSigner}, 'Ann'),
        (${ids.org}, ${ids.strayWaiver}, ${ids.straySigner}, 'Sam')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  const annualScope = { kind: "annual", year: ANNUAL_YEAR } as const;

  it("counts the year's event-less waiver", async () => {
    expect((await fetchGateCheckInput(ids.annualSigner, ids.org, annualScope)).hasSignedWaiver).toBe(true);
  });

  it("does not count an event's waiver whose year is the annual year", async () => {
    expect((await fetchGateCheckInput(ids.straySigner, ids.org, annualScope)).hasSignedWaiver).toBe(false);
  });

  it("agrees with the bulk annual readiness read", async () => {
    const rows = await fetchAllMemberReadiness(ids.org, ANNUAL_YEAR);
    for (const profileId of [ids.annualSigner, ids.straySigner]) {
      const single = checkAllGates(await fetchGateCheckInput(profileId, ids.org, annualScope));
      const bulkRow = rows.find((row) => row.id === profileId);
      if (!bulkRow) throw new Error(`no readiness row for ${profileId}`);
      const bulk = waiverStatus(bulkRow.gateResults.active);
      expect({ profileId, single: waiverStatus(single.active) }).toEqual({ profileId, single: bulk });
    }
  });
});
