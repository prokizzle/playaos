// @vitest-environment node

/**
 * Two events in the same year never mix in the admin member read or export (ADR-132). Runs only
 * against an isolated local Supabase database: set REQUIRE_ADMIN_MEMBER_EVENT_TESTS=1.
 */
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_ADMIN_MEMBER_EVENT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_ADMIN_MEMBER_EVENT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const db = client ? drizzle(client, { schema }) : null;

const ids = {
  org: randomUUID(),
  member: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  participationA: randomUUID(),
  participationB: randomUUID(),
};
const year = 2038;

const { readEventParticipationFields } = await import("../participation/read");
const { getAdminMemberExport } = await import("./admin-export");

describe.skipIf(!client)("admin member event scope — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Scope Camp', ${`scope-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.member}, ${`scope-${ids.member}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, email)
        VALUES (${ids.member}, ${ids.org}, ${ids.member}, ${ids.member.slice(0, 12)}, 'member', 'active',
          ${`scope-${ids.member}@events.invalid`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date) VALUES
        (${ids.eventA}, ${ids.org}, 'first-2038', 'First 2038', 'draft', '2038-06-01'),
        (${ids.eventB}, ${ids.org}, 'second-2038', 'Second 2038', 'draft', '2038-08-20')`;
      // Attending A only; B has a participation that is not attending. The annual row says undecided.
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
        VALUES (${ids.org}, ${ids.member}, ${year}, 'undecided')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response, arrival_date) VALUES
        (${ids.participationA}, ${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed', 'attending', '2038-06-01'),
        (${ids.participationB}, ${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed', 'not_attending', '2038-08-20')`;
      await tx`INSERT INTO public.camp_participation_details (org_id, event_id, participation_id, is_build_crew) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.participationA}, true),
        (${ids.org}, ${ids.eventB}, ${ids.participationB}, false)`;
      // An RV for B, a tent for the annual year, nothing for A.
      await tx`INSERT INTO public.shelters (org_id, owner_user_id, shelter_type, year, event_id) VALUES
        (${ids.org}, ${ids.member}, 'rv', ${year}, ${ids.eventB}),
        (${ids.org}, ${ids.member}, 'tent', ${year}, NULL)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.member}`;
    });
    await client.end();
  });

  it("reads each event's own participation and details", async () => {
    if (!db) throw new Error("no database");
    const a = await readEventParticipationFields(db as never, {
      orgId: ids.org,
      eventId: ids.eventA,
      profileId: ids.member,
    });
    const b = await readEventParticipationFields(db as never, {
      orgId: ids.org,
      eventId: ids.eventB,
      profileId: ids.member,
    });
    expect(a).toMatchObject({ attendanceResponse: "attending", arrivalDate: "2038-06-01", isBuildWeek: true });
    expect(b).toMatchObject({ attendanceResponse: "not_attending", arrivalDate: "2038-08-20", isBuildWeek: false });
  });

  it("exports each event and the annual year without mixing rows", async () => {
    const [a] = await getAdminMemberExport(ids.org, { year, eventId: ids.eventA });
    const [b] = await getAdminMemberExport(ids.org, { year, eventId: ids.eventB });
    const [annual] = await getAdminMemberExport(ids.org, { year });
    expect(a).toMatchObject({ isAttending: true, shelterType: null, ownsRvShelter: false });
    expect(b).toMatchObject({ isAttending: false, shelterType: "rv", ownsRvShelter: true });
    expect(annual).toMatchObject({ isAttending: false, shelterType: "tent", ownsRvShelter: false });
  });
});
