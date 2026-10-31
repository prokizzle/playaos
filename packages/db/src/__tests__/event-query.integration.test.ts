// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { getEventById, listEventParticipations, listEvents, resolveLegacyCampYearEvent } from "../queries/events";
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
  otherOrg: randomUUID(),
  profile: randomUUID(),
  main: randomUUID(),
  regional: randomUUID(),
  other: randomUUID(),
  mainParticipation: randomUUID(),
  regionalParticipation: randomUUID(),
};
const year = 2036;

describe.skipIf(!client)("canonical event query scoping", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE id = ${ids.profile} AND org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("keeps a year-based legacy adapter on its exact main event and scopes event IDs by org", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Query Org', ${`event-query-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Org', ${`event-query-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.main}, ${ids.org}, 'main-event', 'Main event', 'published', '2036-09-01', '2036-09-07', 'UTC'),
        (${ids.regional}, ${ids.org}, 'regional-event', 'Regional event', 'published', '2036-06-01', '2036-06-02', 'UTC'),
        (${ids.other}, ${ids.otherOrg}, 'other-event', 'Other organization event', 'published', '2036-06-01', '2036-06-02', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.profile}, ${ids.org}, ${ids.profile.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.mainParticipation}, ${ids.org}, ${ids.main}, ${ids.profile}, 'confirmed', 'attending'),
        (${ids.regionalParticipation}, ${ids.org}, ${ids.regional}, ${ids.profile}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.main}, ${year}, 'active')`;
    });

    await expect(resolveLegacyCampYearEvent(ids.org, year)).resolves.toMatchObject({
      status: "matched",
      event: { id: ids.main, orgId: ids.org, sourceYear: year },
    });
    await expect(listEvents(ids.org)).resolves.toHaveLength(2);
    await expect(listEventParticipations(ids.org, ids.main)).resolves.toMatchObject([
      { id: ids.mainParticipation, eventId: ids.main, profileId: ids.profile },
    ]);
    await expect(getEventById(ids.org, ids.other)).resolves.toBeUndefined();

    await client`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
      VALUES (${ids.org}, ${ids.regional}, ${year}, 'active')`;
    await expect(resolveLegacyCampYearEvent(ids.org, year)).resolves.toEqual({ status: "ambiguous" });
  });
});
