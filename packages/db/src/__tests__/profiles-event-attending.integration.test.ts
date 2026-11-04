// @vitest-environment node

/**
 * Runtime check for the event-scoped members-list filter (listProfiles with eventId).
 *
 * The filter is one correlated EXISTS on event_participations inside the relational
 * profiles query, so the correlation to the outer "profiles" row only proves out against
 * Postgres: the unit test sees the rendered SQL, not which rows it returns.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listProfiles } from "../queries/profiles";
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

const ids = {
  org: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  attending: randomUUID(),
  notAttending: randomUUID(),
  unanswered: randomUUID(),
  declined: randomUUID(),
  otherEventOnly: randomUUID(),
  noParticipation: randomUUID(),
};
const profileIds = [
  ids.attending,
  ids.notAttending,
  ids.unanswered,
  ids.declined,
  ids.otherEventOnly,
  ids.noParticipation,
];

function sortedIds(rows: { id: string }[]) {
  return rows.map((row) => row.id).sort();
}

describe.skipIf(!client)("listProfiles event attendance filter (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Event attending filter', ${`event-attending-${ids.org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.event}, ${ids.org}, 'filter-event', 'Filter event', 'published', '2037-09-01', '2037-09-07', 'UTC'),
        (${ids.otherEvent}, ${ids.org}, 'other-event', 'Other event', 'published', '2037-06-01', '2037-06-02', 'UTC')`;
      for (const id of profileIds) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.event}, ${ids.attending}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.event}, ${ids.notAttending}, 'confirmed', 'not_attending'),
        (${ids.org}, ${ids.event}, ${ids.unanswered}, 'pending', NULL),
        (${ids.org}, ${ids.event}, ${ids.declined}, 'declined', 'attending'),
        (${ids.org}, ${ids.otherEvent}, ${ids.otherEventOnly}, 'confirmed', 'attending')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("lists only the event's visible participants", async () => {
    const rows = await listProfiles(ids.org, { eventId: ids.event });
    expect(sortedIds(rows)).toEqual([ids.attending, ids.notAttending, ids.unanswered].sort());
  });

  it("attending=true keeps only participants who answered attending", async () => {
    const rows = await listProfiles(ids.org, { eventId: ids.event, attending: true });
    expect(sortedIds(rows)).toEqual([ids.attending]);
  });

  it("attending=false keeps the rest of the event's participants, including unanswered", async () => {
    const rows = await listProfiles(ids.org, { eventId: ids.event, attending: false });
    expect(sortedIds(rows)).toEqual([ids.notAttending, ids.unanswered].sort());
  });
});
