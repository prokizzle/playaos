// @vitest-environment node

/**
 * The meals report counts attendees from five days before an event to seven days after it
 * (playa-0i3qp.11.2.8). `event_daily_headcount` stops at the event and phase dates, so this
 * window is read by `getEventDailyPresence`. Runs only against an isolated local Supabase
 * database: set REQUIRE_EVENT_DAILY_PRESENCE_TESTS=1.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_DAILY_PRESENCE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_DAILY_PRESENCE_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  otherOrgEvent: randomUUID(),
  builder: randomUUID(),
  burner: randomUUID(),
  declined: randomUUID(),
  outsider: randomUUID(),
};
const people = [ids.builder, ids.burner, ids.declined, ids.outsider];

const { getEventDailyPresence } = await import("./event-logistics");

describe.skipIf(!client)("getEventDailyPresence — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Presence Camp', ${`presence-${ids.org}`}),
        (${ids.otherOrg}, 'Other Camp', ${`presence-${ids.otherOrg}`})`;
      for (const id of people) {
        const org = id === ids.outsider ? ids.otherOrg : ids.org;
        await tx`INSERT INTO auth.users (id, email) VALUES (${id}, ${`presence-${id}@events.invalid`})`;
        await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, email)
          VALUES (${id}, ${org}, ${id}, ${id.slice(0, 12)}, 'member', 'active', ${`presence-${id}@events.invalid`})`;
      }
      // The builder answered dietary questions only on their profile.
      await tx`UPDATE public.profiles SET dietary_restrictions = ARRAY['vegan'] WHERE id = ${ids.builder}`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date) VALUES
        (${ids.event}, ${ids.org}, 'burn-2037', 'Burn 2037', 'draft', '2037-08-30', '2037-09-06'),
        (${ids.otherEvent}, ${ids.org}, 'retreat-2037', 'Retreat 2037', 'draft', '2037-08-30', '2037-09-06'),
        (${ids.otherOrgEvent}, ${ids.otherOrg}, 'burn-2037', 'Burn 2037', 'draft', '2037-08-30', '2037-09-06')`;
      await tx`INSERT INTO public.event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions)
        VALUES
        (${ids.org}, ${ids.event}, ${ids.builder}, 'confirmed', 'attending', '2037-08-26', '2037-09-10', NULL),
        (${ids.org}, ${ids.event}, ${ids.burner}, 'confirmed', 'attending', '2037-08-30', '2037-09-06', ARRAY['gluten_free']),
        (${ids.org}, ${ids.event}, ${ids.declined}, 'confirmed', 'not_attending', '2037-08-25', '2037-09-13', NULL),
        (${ids.org}, ${ids.otherEvent}, ${ids.burner}, 'confirmed', 'attending', '2037-08-25', '2037-09-13', NULL),
        (${ids.otherOrg}, ${ids.otherOrgEvent}, ${ids.outsider}, 'confirmed', 'attending', '2037-08-25', '2037-09-13', NULL)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const org of [ids.org, ids.otherOrg]) {
        await tx`DELETE FROM public.event_participations WHERE org_id = ${org}`;
        await tx`DELETE FROM public.events WHERE org_id = ${org}`;
        await tx`DELETE FROM public.profiles WHERE org_id = ${org}`;
        await tx`DELETE FROM public.organizations WHERE id = ${org}`;
      }
      for (const id of people) await tx`DELETE FROM auth.users WHERE id = ${id}`;
    });
    await client.end();
  });

  it("counts the event's attendees on every day from five days before to seven days after", async () => {
    const rows = await getEventDailyPresence(ids.org, ids.event, "2037-08-25", "2037-09-13");
    const byDay = new Map(rows.map((row) => [row.dateValue, row]));

    expect(rows).toHaveLength(20);
    expect(byDay.get("2037-08-25")).toMatchObject({ totalPresent: 0 });
    // Build week: only the early arriver, whose profile answer counts.
    expect(byDay.get("2037-08-26")).toMatchObject({ totalPresent: 1, vegans: 1, glutenFree: 0 });
    expect(byDay.get("2037-08-30")).toMatchObject({ totalPresent: 2, vegans: 1, glutenFree: 1 });
    expect(byDay.get("2037-09-06")).toMatchObject({ totalPresent: 2 });
    // Strike: the burner has left; the builder stays to 09-10.
    expect(byDay.get("2037-09-07")).toMatchObject({ totalPresent: 1, vegans: 1, glutenFree: 0 });
    expect(byDay.get("2037-09-10")).toMatchObject({ totalPresent: 1 });
    expect(byDay.get("2037-09-11")).toMatchObject({ totalPresent: 0 });
    expect(byDay.get("2037-09-13")).toMatchObject({ totalPresent: 0 });
  });
});
