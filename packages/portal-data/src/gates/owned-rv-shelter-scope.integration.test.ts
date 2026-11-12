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

import { fetchAllMemberReadiness, fetchEventMemberReadiness } from "./bulk";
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
  /** Owns an annual RV and also pays the RV dues of another member's (playa-0i3qp.11.120). */
  ownerAndPayer: randomUUID(),
  /** Owns the annual RV whose dues `ownerAndPayer` pays. */
  payee: randomUUID(),
  /** Owns an annual RV and pays the dues of an ownerless one (playa-0i3qp.11.120 review). */
  ownerlessAnnualPayer: randomUUID(),
  /** Owns an RV of the second event and pays the dues of an ownerless one there. */
  ownerlessEventPayer: randomUUID(),
};
/** Sorts first, so a read that is not owner-first would see the RV `ownerAndPayer` only pays for. */
const PAID_FOR_SHELTER = "00000000-0000-4000-8000-000000000120";
const OWNED_SHELTER = "ffffffff-ffff-4fff-bfff-ffffffffff20";
/**
 * Ownerless RVs sort first by id. `owner_user_id = p.id` is NULL for them, and `DESC` alone sorts
 * NULL ahead of true, so the bulk read would take the ownerless RV (no length) over the owned one.
 */
const OWNERLESS_ANNUAL_SHELTER = "00000000-0000-4000-8000-000000000121";
const OWNERLESS_EVENT_SHELTER = "00000000-0000-4000-8000-000000000122";

describe.skipIf(!client)("gates owned-RV-shelter read per scope (playa-0i3qp.11.104)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Gates RV scope', ${`gates-rv-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, referral_code, role, status) VALUES
        (${ids.eventOwner}, ${ids.org}, 'Eve', ${ids.eventOwner.slice(0, 12)}, 'member', 'active'),
        (${ids.annualOwner}, ${ids.org}, 'Ann', ${ids.annualOwner.slice(0, 12)}, 'member', 'active'),
        (${ids.strayOwner}, ${ids.org}, 'Sam', ${ids.strayOwner.slice(0, 12)}, 'member', 'active'),
        (${ids.ownerAndPayer}, ${ids.org}, 'Pat', ${ids.ownerAndPayer.slice(0, 12)}, 'member', 'active'),
        (${ids.payee}, ${ids.org}, 'Lee', ${ids.payee.slice(0, 12)}, 'member', 'active'),
        (${ids.ownerlessAnnualPayer}, ${ids.org}, 'Ola', ${ids.ownerlessAnnualPayer.slice(0, 12)}, 'member', 'active'),
        (${ids.ownerlessEventPayer}, ${ids.org}, 'Ole', ${ids.ownerlessEventPayer.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.firstEvent}, ${ids.org}, ${`first-${ids.firstEvent}`}, 'First', ${`${EVENT_YEAR}-06-01`}),
        (${ids.secondEvent}, ${ids.org}, ${`second-${ids.secondEvent}`}, 'Second', ${`${EVENT_YEAR}-08-25`}),
        (${ids.laterEvent}, ${ids.org}, ${`later-${ids.laterEvent}`}, 'Later', ${`${ANNUAL_YEAR + 1}-08-25`})`;
      // An event's shelter owner must take part in that event (shelters_owner_participant_same_event_fkey).
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.secondEvent}, ${ids.eventOwner}, 'confirmed'),
        (${ids.org}, ${ids.laterEvent}, ${ids.strayOwner}, 'confirmed'),
        (${ids.org}, ${ids.secondEvent}, ${ids.ownerlessEventPayer}, 'confirmed')`;
      await tx`INSERT INTO public.shelters (org_id, shelter_type, owner_user_id, year, event_id, rv_length_ft) VALUES
        (${ids.org}, 'rv', ${ids.eventOwner}, ${EVENT_YEAR}, ${ids.secondEvent}, 30),
        (${ids.org}, 'rv', ${ids.annualOwner}, ${ANNUAL_YEAR}, NULL, 25),
        (${ids.org}, 'trailer', ${ids.strayOwner}, ${ANNUAL_YEAR}, ${ids.laterEvent}, 20)`;
      // The paid-for RV goes in first and sorts first; it has no length, the owned one does.
      await tx`INSERT INTO public.shelters
        (id, org_id, shelter_type, owner_user_id, rv_dues_payer_user_id, year, event_id, rv_length_ft) VALUES
        (${PAID_FOR_SHELTER}, ${ids.org}, 'rv', ${ids.payee}, ${ids.ownerAndPayer}, ${ANNUAL_YEAR}, NULL, NULL),
        (${OWNED_SHELTER}, ${ids.org}, 'rv', ${ids.ownerAndPayer}, NULL, ${ANNUAL_YEAR}, NULL, 28),
        (${OWNERLESS_ANNUAL_SHELTER}, ${ids.org}, 'rv', NULL, ${ids.ownerlessAnnualPayer}, ${ANNUAL_YEAR}, NULL, NULL),
        (${OWNERLESS_EVENT_SHELTER}, ${ids.org}, 'rv', NULL, ${ids.ownerlessEventPayer}, ${EVENT_YEAR}, ${ids.secondEvent}, NULL)`;
      await tx`INSERT INTO public.shelters (org_id, shelter_type, owner_user_id, year, event_id, rv_length_ft) VALUES
        (${ids.org}, 'rv', ${ids.ownerlessAnnualPayer}, ${ANNUAL_YEAR}, NULL, 26),
        (${ids.org}, 'rv', ${ids.ownerlessEventPayer}, ${EVENT_YEAR}, ${ids.secondEvent}, 32)`;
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

  it("reads the RV a member owns, not one they only pay for (playa-0i3qp.11.120)", async () => {
    const input = await fetchGateCheckInput(ids.ownerAndPayer, ids.org, annualScope);
    expect(input).toMatchObject({ ownsRvShelter: true, rvLengthFt: 28 });
    const row = (await fetchAllMemberReadiness(ids.org, ANNUAL_YEAR)).find((r) => r.id === ids.ownerAndPayer);
    // Both reads give the shelter gate the same RV requirements, dimensions included.
    const requirementStatus = (gate: { requirements: { id: string; status: string }[] }) =>
      gate.requirements.map(({ id, status }) => ({ id, status }));
    expect(row && requirementStatus(row.gateResults.shelter)).toEqual(requirementStatus(checkShelterGate(input)));
    expect(row && requirementStatus(row.gateResults.shelter)).toContainEqual({
      id: "rv_dimensions",
      status: "complete",
    });
  });

  it.each([
    ["annual", () => fetchAllMemberReadiness(ids.org, ANNUAL_YEAR), () => ids.ownerlessAnnualPayer],
    ["event", () => fetchEventMemberReadiness(ids.org, ids.secondEvent), () => ids.ownerlessEventPayer],
  ])("%s bulk readiness reads the owned RV before an ownerless one the member pays for", async (_scope, read, who) => {
    const row = (await read()).find((r) => r.id === who());
    if (!row) throw new Error(`no readiness row for ${who()}`);
    const requirementIds = row.gateResults.shelter.requirements.map((r: { id: string }) => r.id);
    // The owner's RV fee and dimension requirements both stay, and the owned RV's length counts.
    expect(requirementIds).toEqual(expect.arrayContaining(["rv_fees", "rv_dimensions"]));
    expect(row.gateResults.shelter.requirements).toContainEqual(
      expect.objectContaining({ id: "rv_dimensions", status: "complete" }),
    );
  });

  it("agrees with the bulk annual readiness read", async () => {
    // The shelter gate asks for the RV fee only of an RV owner, so it carries ownsRvShelter.
    const asksRvFee = (gate: { requirements: { id: string }[] }) => gate.requirements.some((r) => r.id === "rv_fees");
    const rows = await fetchAllMemberReadiness(ids.org, ANNUAL_YEAR);
    for (const [profileId, owns] of [
      [ids.annualOwner, true],
      [ids.strayOwner, false],
      [ids.ownerAndPayer, true],
      [ids.payee, true],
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
