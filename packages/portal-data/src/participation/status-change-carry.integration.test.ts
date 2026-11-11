// @vitest-environment node

/**
 * A status-only participation change must not outrank a newer annual answer (playa-0i3qp.11.60,
 * ADR-128 amendment). An organizer decision and a registration status change both move
 * `event_participations.updated_at`; the annual carry compares `fields_updated_at`, which they leave
 * alone, so the member's newer annual attendance is still what the main event reads afterwards.
 *
 * Runs only when DATABASE_URL points at an isolated local Supabase database (localhost). The
 * functions under test use `dbAdmin`, which connects with the same DATABASE_URL, so a remote URL
 * is never used: the suite is skipped instead.
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
const client = databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2037;
const ids = {
  org: randomUUID(),
  organizer: randomUUID(),
  decided: randomUUID(),
  registered: randomUUID(),
  event: randomUUID(),
  decidedParticipation: randomUUID(),
  registeredParticipation: randomUUID(),
};

const { decideEventParticipation } = await import("../members/event-participation-status");
const { registerForEvent } = await import("../members/event-registration");
const { readMemberEventParticipationFields } = await import("./member-profile-read");

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

interface Stamps {
  status: string;
  fields: string;
  updated: string;
  annual: string;
}

/** The participation's status and both stamps, and the annual row's stamp. */
async function stampsOf(profileId: string): Promise<Stamps> {
  const [row] = await sql()<Stamps[]>`
    SELECT ep.status, ep.fields_updated_at::text AS fields, ep.updated_at::text AS updated,
      mcy.updated_at::text AS annual
    FROM public.event_participations ep
    JOIN public.member_camp_years mcy
      ON mcy.org_id = ep.org_id AND mcy.user_id = ep.profile_id AND mcy.year = ${YEAR}
    WHERE ep.org_id = ${ids.org} AND ep.event_id = ${ids.event} AND ep.profile_id = ${profileId}`;
  if (!row) throw new Error("participation or annual row missing");
  return row;
}

/** The status change moved updated_at past the annual answer but left the carry stamp before it. */
function expectStatusOnlyStamps(stamps: Stamps) {
  expect(Date.parse(stamps.updated)).toBeGreaterThan(Date.parse(stamps.annual));
  expect(Date.parse(stamps.fields)).toBeLessThan(Date.parse(stamps.annual));
}

describe.skipIf(!client)("status changes keep the annual carry — isolated local Supabase", () => {
  beforeAll(async () => {
    const members = [ids.organizer, ids.decided, ids.registered];
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Carry Camp', ${`carry-${ids.org}`})`;
      for (const id of members) {
        await tx`INSERT INTO auth.users (id, email) VALUES (${id}, ${`carry-${id}@events.invalid`})`;
        await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id}, ${id.slice(0, 12)}, ${id === ids.organizer ? "admin" : "member"}, 'active')`;
      }
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, registration_mode, capacity, published_at)
        VALUES (${ids.event}, ${ids.org}, 'main', 'Main Burn', 'published', '2037-08-24', '2037-08-31', 'UTC', 'open', NULL, now())`;
      // The event is the year's main event, so the annual row is carried onto it.
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${YEAR}, 'active')`;
      // The event's attendance was last changed two days ago; the annual answer is a day newer.
      await tx`INSERT INTO public.event_participations
        (id, org_id, event_id, profile_id, status, attendance_response, fields_updated_at) VALUES
        (${ids.decidedParticipation}, ${ids.org}, ${ids.event}, ${ids.decided}, 'pending', 'undecided', now() - interval '2 days'),
        (${ids.registeredParticipation}, ${ids.org}, ${ids.event}, ${ids.registered}, 'cancelled', 'undecided', now() - interval '2 days')`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response, updated_at) VALUES
        (${ids.org}, ${ids.decided}, ${YEAR}, 'attending', now() - interval '1 day'),
        (${ids.org}, ${ids.registered}, ${YEAR}, 'attending', now() - interval '1 day')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN ${tx([ids.organizer, ids.decided, ids.registered])}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("an organizer decision leaves the member's newer annual attendance carried", async () => {
    await decideEventParticipation({
      orgId: ids.org,
      eventId: ids.event,
      participationId: ids.decidedParticipation,
      decision: "confirmed",
      editorProfileId: ids.organizer,
    });

    const stamps = await stampsOf(ids.decided);
    expect(stamps.status).toBe("confirmed");
    expectStatusOnlyStamps(stamps);
    const fields = await readMemberEventParticipationFields(
      { orgId: ids.org, eventId: ids.event, profileId: ids.decided },
      YEAR,
    );
    expect(fields?.attendanceResponse).toBe("attending");
  });

  it("a registration status change leaves the member's newer annual attendance carried", async () => {
    const result = await registerForEvent({ orgId: ids.org, profileId: ids.registered, eventId: ids.event });

    expect(result).toMatchObject({ status: "confirmed", changed: true });
    const stamps = await stampsOf(ids.registered);
    expectStatusOnlyStamps(stamps);
    const fields = await readMemberEventParticipationFields(
      { orgId: ids.org, eventId: ids.event, profileId: ids.registered },
      YEAR,
    );
    expect(fields?.attendanceResponse).toBe("attending");
  });
});
