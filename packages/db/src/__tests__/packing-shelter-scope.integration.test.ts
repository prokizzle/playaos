/**
 * Integration test: the packing shelter filter reads the member's shelter assignment by the
 * request scope rule (playa-0i3qp.11.5.12), against real rows.
 *
 * An event-created shelter stores `event_id` and no `year`, so the old `year = Y` lookup never
 * found it and the member saw the unfiltered list. An event scope matches `event_id = E` only; an
 * annual scope matches `year = Y AND event_id IS NULL`, so an event's shelter that also carries a
 * year (every prod shelter does) never answers an annual request.
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/packing-shelter-scope.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { resolveShelterType } from "../queries/shelter-preference";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL_RLS;

const ids = {
  org: randomUUID(),
  user: randomUUID(),
  eventCreated: randomUUID(),
  eventWithYear: randomUUID(),
  eventShelter: randomUUID(),
  eventYearShelter: randomUUID(),
  legacyShelter: randomUUID(),
};

describe.skipIf(!hasDb)("packing shelter filter scope (integration)", () => {
  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO organizations (id, name, slug)
      VALUES (${ids.org}, 'Packing shelter scope', ${`packing-shelter-scope-${ids.org}`})`);
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email) VALUES (${ids.user}, ${`member-${ids.user}@packing.invalid`})`);
    await dbAdmin.execute(sql`
      INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status)
      VALUES (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active')`);
    await dbAdmin.execute(sql`
      INSERT INTO events (id, org_id, slug, name) VALUES
        (${ids.eventCreated}, ${ids.org}, 'event-created', 'Event-created shelter'),
        (${ids.eventWithYear}, ${ids.org}, 'event-with-year', 'Event shelter with a year')`);
    // An event shelter's owner and each assigned member must participate in that event
    // (shelters_owner_participant_same_event_fkey, shelter_assignments_participant_same_event_fkey).
    await dbAdmin.execute(sql`
      INSERT INTO event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.eventCreated}, ${ids.user}, 'confirmed'),
        (${ids.org}, ${ids.eventWithYear}, ${ids.user}, 'confirmed')`);
    await dbAdmin.execute(sql`
      INSERT INTO shelters (id, org_id, event_id, year, shelter_type, owner_user_id) VALUES
        (${ids.eventShelter}, ${ids.org}, ${ids.eventCreated}, NULL, 'rv', ${ids.user}),
        (${ids.eventYearShelter}, ${ids.org}, ${ids.eventWithYear}, 2026, 'shiftpod', ${ids.user}),
        (${ids.legacyShelter}, ${ids.org}, NULL, 2025, 'tent', ${ids.user})`);
    await dbAdmin.execute(sql`
      INSERT INTO shelter_assignments (org_id, event_id, shelter_id, user_id) VALUES
        (${ids.org}, ${ids.eventCreated}, ${ids.eventShelter}, ${ids.user}),
        (${ids.org}, ${ids.eventWithYear}, ${ids.eventYearShelter}, ${ids.user}),
        (${ids.org}, NULL, ${ids.legacyShelter}, ${ids.user})`);
  });

  afterAll(async () => {
    // profiles.org_id has no ON DELETE action, so children go first.
    await dbAdmin.execute(sql`DELETE FROM shelter_assignments WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM shelters WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM event_participations WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${ids.user}`);
  });

  const resolve = (scope: Parameters<typeof resolveShelterType>[0]["scope"]) =>
    resolveShelterType({ supabaseUserId: ids.user, orgId: ids.org, scope });

  it("finds an event-created shelter (year NULL) under its event's scope", async () => {
    expect(await resolve({ kind: "event", eventId: ids.eventCreated })).toBe("rv");
  });

  it("matches an event's shelter by event_id, ignoring the year it carries", async () => {
    expect(await resolve({ kind: "event", eventId: ids.eventWithYear })).toBe("shiftpod");
  });

  it("finds a legacy annual shelter under the annual scope for its year", async () => {
    expect(await resolve({ kind: "annual", year: 2025 })).toBe("tent");
  });

  it("does not answer an annual request with an event's shelter of the same year", async () => {
    expect(await resolve({ kind: "annual", year: 2026 })).toBeNull();
  });

  it("reads no assignment under scope none", async () => {
    expect(await resolve({ kind: "none" })).toBeNull();
    expect(
      await resolveShelterType({
        explicit: "hexayurt",
        supabaseUserId: ids.user,
        orgId: ids.org,
        scope: { kind: "none" },
      }),
    ).toBe("hexayurt");
  });
});
