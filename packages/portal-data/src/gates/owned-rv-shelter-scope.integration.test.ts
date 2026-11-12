// @vitest-environment node

/**
 * Runtime check for the gates' owned-RV-shelter read in each scope (playa-0i3qp.11.104).
 *
 * An event scope reads the event's shelters. The annual scope, which only arises for a year with
 * no event, reads that year's event-less shelters, as the bulk readiness read already did. Before
 * this fix the single-member read matched by year alone, so an event's shelter whose year fell in
 * an event-less year counted for the annual gate while the bulk list did not count it.
 */

import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fetchAllMemberReadiness } from "./bulk";
import { checkShelterGate } from "./index";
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

/** Two events share this year. */
const EVENT_YEAR = 2091;
/** No event starts in this year, so it resolves to the annual scope. */
const ANNUAL_YEAR = 2092;
const ids = {
  org: randomUUID(),
  firstEvent: randomUUID(),
  secondEvent: randomUUID(),
  laterEvent: randomUUID(),
  /** Owns an RV shelter of the second event only. */
  eventOwner: randomUUID(),
  /** Owns an event-less RV shelter of the annual year. */
  annualOwner: randomUUID(),
  /** Owns only an event's RV shelter whose year is the annual year. */
  strayOwner: randomUUID(),
};

describe.skipIf(!client)("gates owned-RV-shelter read per scope (playa-0i3qp.11.104)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Gates RV scope', ${`gates-rv-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, referral_code, role, status) VALUES
        (${ids.eventOwner}, ${ids.org}, 'Eve', ${ids.eventOwner.slice(0, 12)}, 'member', 'active'),
        (${ids.annualOwner}, ${ids.org}, 'Ann', ${ids.annualOwner.slice(0, 12)}, 'member', 'active'),
        (${ids.strayOwner}, ${ids.org}, 'Sam', ${ids.strayOwner.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.firstEvent}, ${ids.org}, ${`first-${ids.firstEvent}`}, 'First', ${`${EVENT_YEAR}-06-01`}),
        (${ids.secondEvent}, ${ids.org}, ${`second-${ids.secondEvent}`}, 'Second', ${`${EVENT_YEAR}-08-25`}),
        (${ids.laterEvent}, ${ids.org}, ${`later-${ids.laterEvent}`}, 'Later', ${`${ANNUAL_YEAR + 1}-08-25`})`;
      // An event's shelter owner must take part in that event (shelters_owner_participant_same_event_fkey).
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.secondEvent}, ${ids.eventOwner}, 'confirmed'),
        (${ids.org}, ${ids.laterEvent}, ${ids.strayOwner}, 'confirmed')`;
      await tx`INSERT INTO public.shelters (org_id, shelter_type, owner_user_id, year, event_id, rv_length_ft) VALUES
        (${ids.org}, 'rv', ${ids.eventOwner}, ${EVENT_YEAR}, ${ids.secondEvent}, 30),
        (${ids.org}, 'rv', ${ids.annualOwner}, ${ANNUAL_YEAR}, NULL, 25),
        (${ids.org}, 'trailer', ${ids.strayOwner}, ${ANNUAL_YEAR}, ${ids.laterEvent}, 20)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  const eventScope = (eventId: string) => ({ kind: "event", eventId, year: EVENT_YEAR }) as const;
  const annualScope = { kind: "annual", year: ANNUAL_YEAR } as const;

  it("counts only the selected event's shelter when two events share a year", async () => {
    expect((await fetchGateCheckInput(ids.eventOwner, ids.org, eventScope(ids.firstEvent))).ownsRvShelter).toBe(false);
    expect((await fetchGateCheckInput(ids.eventOwner, ids.org, eventScope(ids.secondEvent))).ownsRvShelter).toBe(true);
  });

  it("counts the annual year's event-less shelter", async () => {
    const input = await fetchGateCheckInput(ids.annualOwner, ids.org, annualScope);
    expect(input).toMatchObject({ ownsRvShelter: true, rvLengthFt: 25 });
  });

  it("does not count an event's shelter whose year is the annual year", async () => {
    const input = await fetchGateCheckInput(ids.strayOwner, ids.org, annualScope);
    expect(input).toMatchObject({ ownsRvShelter: false, rvLengthFt: null });
  });

  it("agrees with the bulk annual readiness read", async () => {
    // The shelter gate asks for the RV fee only of an RV owner, so it carries ownsRvShelter.
    const asksRvFee = (gate: { requirements: { id: string }[] }) => gate.requirements.some((r) => r.id === "rv_fees");
    const rows = await fetchAllMemberReadiness(ids.org, ANNUAL_YEAR);
    for (const [profileId, owns] of [
      [ids.annualOwner, true],
      [ids.strayOwner, false],
    ] as const) {
      const bulkRow = rows.find((row) => row.id === profileId);
      if (!bulkRow) throw new Error(`no readiness row for ${profileId}`);
      const single = checkShelterGate(await fetchGateCheckInput(profileId, ids.org, annualScope));
      expect({ profileId, bulk: asksRvFee(bulkRow.gateResults.shelter), single: asksRvFee(single) }).toEqual({
        profileId,
        bulk: owns,
        single: owns,
      });
    }
  });
});
