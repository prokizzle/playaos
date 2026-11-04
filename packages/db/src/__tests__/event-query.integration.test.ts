// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import {
  eventMatchesYear,
  getEventById,
  listEventParticipations,
  listEvents,
  resolveLegacyCampYearEvent,
  resolveYearOnlyEvent,
} from "../queries/events";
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

// One client serves both suites; close it after both have cleaned up.
afterAll(async () => {
  await client?.end();
});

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

const yearIds = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  mappedAndDated: randomUUID(),
  datedOnly: randomUUID(),
  mappedInAmbiguousYear: randomUUID(),
  unmappedInAmbiguousYear: randomUUID(),
  mappedWithoutDates: randomUUID(),
  undatedUnmapped: randomUUID(),
  foreign: randomUUID(),
};

describe.skipIf(!client)("year-only event resolution (ADR-132)", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id IN (${yearIds.org}, ${yearIds.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${yearIds.org}, ${yearIds.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${yearIds.org}, ${yearIds.otherOrg})`;
    });
  });

  it("unions legacy provenance with start dates, per event, and never picks between two", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${yearIds.org}, 'Synthetic Year Org', ${`event-year-${yearIds.org}`}),
        (${yearIds.otherOrg}, 'Synthetic Other Year Org', ${`event-year-${yearIds.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${yearIds.mappedAndDated}, ${yearIds.org}, 'main-2041', 'Main 2041', 'published', '2041-08-25', '2041-09-02', 'UTC'),
        (${yearIds.datedOnly}, ${yearIds.org}, 'regional-2042', 'Regional 2042', 'published', '2042-06-01', '2042-06-03', 'UTC'),
        (${yearIds.mappedInAmbiguousYear}, ${yearIds.org}, 'main-2043', 'Main 2043', 'published', '2043-08-24', '2043-09-01', 'UTC'),
        (${yearIds.unmappedInAmbiguousYear}, ${yearIds.org}, 'regional-2043', 'Regional 2043', 'draft', '2043-05-01', '2043-05-03', NULL),
        (${yearIds.mappedWithoutDates}, ${yearIds.org}, 'main-2044', 'Main 2044', 'draft', NULL, NULL, NULL),
        (${yearIds.undatedUnmapped}, ${yearIds.org}, 'work-weekend', 'Work Weekend', 'draft', NULL, NULL, NULL),
        (${yearIds.foreign}, ${yearIds.otherOrg}, 'foreign-2042', 'Foreign 2042', 'published', '2042-06-01', '2042-06-03', 'UTC')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status) VALUES
        (${yearIds.org}, ${yearIds.mappedAndDated}, 2041, 'finalized'),
        (${yearIds.org}, ${yearIds.mappedInAmbiguousYear}, 2043, 'active'),
        (${yearIds.org}, ${yearIds.mappedWithoutDates}, 2044, 'planning')`;
    });

    // No event in the year: the caller keeps its annual path.
    await expect(resolveYearOnlyEvent(yearIds.org, 2040)).resolves.toEqual({ status: "missing" });
    // A mapping and a start date on the same event count once.
    await expect(resolveYearOnlyEvent(yearIds.org, 2041)).resolves.toMatchObject({
      status: "matched",
      event: { id: yearIds.mappedAndDated },
    });
    // A single event found only by start date still matches; the other org's event is not a candidate.
    await expect(resolveYearOnlyEvent(yearIds.org, 2042)).resolves.toMatchObject({
      status: "matched",
      event: { id: yearIds.datedOnly },
    });
    // A mapped legacy event plus an unmapped new event, even a draft, make the year ambiguous.
    const ambiguous = await resolveYearOnlyEvent(yearIds.org, 2043);
    expect(ambiguous.status).toBe("ambiguous");
    if (ambiguous.status !== "ambiguous") return;
    expect(ambiguous.candidates.map((event) => event.id)).toEqual([
      yearIds.unmappedInAmbiguousYear,
      yearIds.mappedInAmbiguousYear,
    ]);
    // A mapped event without dates still matches its provenance year.
    await expect(resolveYearOnlyEvent(yearIds.org, 2044)).resolves.toMatchObject({
      status: "matched",
      event: { id: yearIds.mappedWithoutDates },
    });

    await expect(eventMatchesYear(yearIds.org, yearIds.mappedAndDated, 2041)).resolves.toBe(true);
    await expect(eventMatchesYear(yearIds.org, yearIds.mappedAndDated, 2042)).resolves.toBe(false);
    await expect(eventMatchesYear(yearIds.org, yearIds.mappedWithoutDates, 2044)).resolves.toBe(true);
    await expect(eventMatchesYear(yearIds.org, yearIds.foreign, 2042)).resolves.toBe(false);
    // playa-0i3qp.22: an event with no start date and no mapping accepts any explicit year,
    // but is never a year-only candidate. An undated event mapped to a year stays pinned to it.
    await expect(eventMatchesYear(yearIds.org, yearIds.undatedUnmapped, 2045)).resolves.toBe(true);
    await expect(resolveYearOnlyEvent(yearIds.org, 2045)).resolves.toEqual({ status: "missing" });
    await expect(eventMatchesYear(yearIds.org, yearIds.mappedWithoutDates, 2045)).resolves.toBe(false);
  });
});
