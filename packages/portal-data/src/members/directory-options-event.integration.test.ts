// @vitest-environment node

/**
 * playa-0i3qp.11.4.9: the member directory options read the self shelter in the caller's resolved
 * scope. Two published events share one year: an event scope sees only its own event's shelters,
 * and the annual scope keeps matching by year, so an event shelter of that year still counts.
 */

import postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const { getMemberDirectoryOptions } = await import("./directory-options");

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

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  self: randomUUID(),
  other: randomUUID(),
  shelterA: randomUUID(),
  shelterB: randomUUID(),
  draftEvent: randomUUID(),
  draftShelter: randomUUID(),
};
/** A year whose only event is a draft, kept apart so the same-year cases above stay deterministic. */
const DRAFT_YEAR = YEAR + 1;
const self = { orgId: ids.org, profileId: ids.self };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!client)("member directory options in two same-year events (playa-0i3qp.11.4.9)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Directory Options Camp', ${`directory-options-${ids.org}`}, 'theme_camp')`;
      for (const id of [ids.self, ids.other]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
      }
      for (const [event, slug] of [
        [ids.eventA, "burn-a"],
        [ids.eventB, "burn-b"],
      ] as const) {
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
          VALUES (${event}, ${ids.org}, ${slug}, ${slug}, 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`},
            'America/Denver', 'theme_camp')`;
        for (const id of [ids.self, ids.other]) {
          await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
            VALUES (${ids.org}, ${event}, ${id}, 'confirmed', 'attending')`;
        }
      }
      // Both event shelters also carry the year, so the annual scope can see them.
      await tx`INSERT INTO public.shelters (id, org_id, event_id, year, owner_user_id, shelter_type, name, max_occupants)
        VALUES (${ids.shelterA}, ${ids.org}, ${ids.eventA}, ${YEAR}, ${ids.other}, 'tent', 'Tent A', 4)`;
      await tx`INSERT INTO public.shelters (id, org_id, event_id, year, owner_user_id, shelter_type, name, max_occupants)
        VALUES (${ids.shelterB}, ${ids.org}, ${ids.eventB}, ${YEAR}, ${ids.other}, 'tent', 'Tent B', 4)`;
      // The self is a confirmed campmate in event B's shelter only.
      await tx`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
        VALUES (${ids.org}, ${ids.eventB}, ${ids.shelterB}, ${ids.self}, false, 'confirmed')`;
      // A draft event's shelter keeps its year; the self is a confirmed campmate in it.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.draftEvent}, ${ids.org}, 'burn-draft', 'burn-draft', 'draft', ${`${DRAFT_YEAR}-08-25`},
          ${`${DRAFT_YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      for (const id of [ids.self, ids.other]) {
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
          VALUES (${ids.org}, ${ids.draftEvent}, ${id}, 'confirmed', 'attending')`;
      }
      await tx`INSERT INTO public.shelters (id, org_id, event_id, year, owner_user_id, shelter_type, name, max_occupants)
        VALUES (${ids.draftShelter}, ${ids.org}, ${ids.draftEvent}, ${DRAFT_YEAR}, ${ids.other}, 'tent', 'Tent D', 4)`;
      await tx`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
        VALUES (${ids.org}, ${ids.draftEvent}, ${ids.draftShelter}, ${ids.self}, false, 'confirmed')`;
    });
  });

  afterEach(async () => {
    await sql()`DELETE FROM public.shelter_assignments
      WHERE org_id = ${ids.org} AND shelter_id = ${ids.shelterA}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("excludes a same-year event B shelter from event A's options", async () => {
    expect(await getMemberDirectoryOptions(self, { year: YEAR, eventId: ids.eventA })).toMatchObject({
      year: YEAR,
      myShelterId: null,
    });
  });

  it("returns event B's shelter in event B's scope", async () => {
    expect((await getMemberDirectoryOptions(self, { year: YEAR, eventId: ids.eventB })).myShelterId).toBe(ids.shelterB);
  });

  it("returns event A's own shelter in event A's scope once the self joins it", async () => {
    await sql()`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
      VALUES (${ids.org}, ${ids.eventA}, ${ids.shelterA}, ${ids.self}, false, 'confirmed')`;
    expect((await getMemberDirectoryOptions(self, { year: YEAR, eventId: ids.eventA })).myShelterId).toBe(ids.shelterA);
  });

  it("keeps the annual scope matching by year, so an event shelter of that year counts", async () => {
    expect((await getMemberDirectoryOptions(self, { year: YEAR })).myShelterId).toBe(ids.shelterB);
  });

  // ADR-128 (#2517 review round 2): for a caller who cannot see drafts, the year's only event being a
  // draft resolves to the annual scope, and that draft's shelter must not come back as theirs.
  it("leaves a draft event's shelter of the year out of the annual match when drafts are hidden", async () => {
    expect(
      (await getMemberDirectoryOptions(self, { year: DRAFT_YEAR }, { hideDraftEvents: true })).myShelterId,
    ).toBeNull();
    expect((await getMemberDirectoryOptions(self, { year: DRAFT_YEAR })).myShelterId).toBe(ids.draftShelter);
    // A published event's shelter of the year still counts on the annual path.
    expect((await getMemberDirectoryOptions(self, { year: YEAR }, { hideDraftEvents: true })).myShelterId).toBe(
      ids.shelterB,
    );
  });
});
