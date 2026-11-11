// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { fixtureOrgReport, sumOrgMappings } from "./backfill-org-report";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_CANONICAL_EVENT_BACKFILL_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_CANONICAL_EVENT_BACKFILL_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  user: randomUUID(),
  invertedDateUser: randomUUID(),
  deletedAccount: randomUUID(),
  participation: randomUUID(),
  invertedDateParticipation: randomUUID(),
  deletedParticipation: randomUUID(),
  weekend: randomUUID(),
  rsvp: randomUUID(),
  deletedRsvp: randomUUID(),
};
const year = 2036;
const weekendName = `${"a".repeat(57)} test`;

describe.skipIf(!client)("canonical event legacy backfill", () => {
  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.account_deletions WHERE supabase_user_id = ${ids.deletedAccount}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.summer_camp_rsvps WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.summer_camp_events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.user}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.invertedDateUser}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.deletedAccount}`;
    });
    await client.end();
  });

  it("keeps a same-year work weekend separate, retains details and is safe to rerun", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    const grants = await client<
      {
        mappings_rls: boolean;
        mappings_select: boolean;
        weekend_details_rls: boolean;
        weekend_details_select: boolean;
        weekend_details_insert: boolean;
      }[]
    >`
      SELECT
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.event_migration_mappings'::regclass) AS mappings_rls,
        has_table_privilege('authenticated', 'public.event_migration_mappings', 'SELECT') AS mappings_select,
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.work_weekend_event_details'::regclass) AS weekend_details_rls,
        has_table_privilege('authenticated', 'public.work_weekend_event_details', 'SELECT') AS weekend_details_select,
        has_table_privilege('authenticated', 'public.work_weekend_event_details', 'INSERT') AS weekend_details_insert`;
    expect(grants).toEqual([
      {
        mappings_rls: true,
        mappings_select: false,
        weekend_details_rls: true,
        weekend_details_select: true,
        weekend_details_insert: false,
      },
    ]);
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Synthetic Event Camp', ${`event-backfill-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.user}, ${`backfill-${ids.user}@events.invalid`}),
        (${ids.invertedDateUser}, ${`backfill-${ids.invertedDateUser}@events.invalid`}),
        (${ids.deletedAccount}, ${`backfill-${ids.deletedAccount}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES
          (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active'),
          (${ids.invertedDateUser}, ${ids.org}, ${ids.invertedDateUser}, ${ids.invertedDateUser.slice(0, 12)}, 'member', 'active'),
          (${ids.deletedAccount}, ${ids.org}, ${ids.deletedAccount}, ${ids.deletedAccount.slice(0, 12)}, 'member', 'inactive')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status, lessons_learned)
        VALUES (${ids.org}, ${year - 1}, 'finalized', 'Synthetic prior-year history')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status, rolled_from_year, lessons_learned)
        VALUES (${ids.org}, ${year}, 'active', ${year - 1}, 'Synthetic camp-year history')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status, rolled_from_year, lessons_learned)
        VALUES (${ids.org}, ${year + 1}, 'finalized', ${year + 1}, 'Synthetic self-rollover')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${randomUUID()}, ${ids.org}, 'regional-source', 'Regional work party', 'published', '2036-07-01', '2036-07-02', 'UTC')`;
      await tx`INSERT INTO public.applications (org_id, user_id, year, event_id, decision)
        SELECT ${ids.org}, ${ids.user}, ${year}, id, 'rejected' FROM public.events
        WHERE org_id = ${ids.org} AND slug = 'regional-source'`;
      await tx`INSERT INTO public.member_camp_years (
        id, org_id, user_id, year, attendance_response, arrival_date, departure_date, is_build_week,
        ticket_notes, vehicle_pass_status, vehicle_pass_confirmation
      ) VALUES (
        ${ids.participation}, ${ids.org}, ${ids.user}, ${year}, 'undecided', '2036-09-02', '2036-09-07', true,
        'Synthetic ticket note', 'have_pass', 'SYNTHETIC-PASS'
      )`;
      await tx`INSERT INTO public.member_camp_years (id, org_id, user_id, year, arrival_date, departure_date)
        VALUES (${ids.invertedDateParticipation}, ${ids.org}, ${ids.invertedDateUser}, ${year}, '2036-09-07', '2036-09-02')`;
      await tx`INSERT INTO public.member_camp_years (id, org_id, user_id, year)
        VALUES (${ids.deletedParticipation}, ${ids.org}, ${ids.deletedAccount}, ${year})`;
      await tx`INSERT INTO public.summer_camp_events (
          id, org_id, name, year, start_date, end_date, is_active, itinerary, available_nights
        ) VALUES (
          ${ids.weekend}, ${ids.org}, ${weekendName}, ${year}, '2036-06-12', '2036-06-14', true,
          '[{"day":"Friday","activity":"Build"}]'::jsonb, '["2036-06-12","2036-06-13"]'::jsonb
        )`;
      await tx`INSERT INTO public.summer_camp_rsvps (
          id, org_id, user_id, event_id, status, nights_attending, is_day_trip_only, amount_paid
        ) VALUES (
          ${ids.rsvp}, ${ids.org}, ${ids.user}, ${ids.weekend}, 'confirmed', '["2036-06-12"]'::jsonb, false, 42.50
        )`;
      await tx`INSERT INTO public.summer_camp_rsvps (
          id, org_id, user_id, event_id, status, nights_attending, is_day_trip_only, amount_paid, notes, dietary_restrictions
        ) VALUES (
          ${ids.deletedRsvp}, ${ids.org}, ${ids.deletedAccount}, ${ids.weekend}, 'confirmed', '[]'::jsonb, false, 0, 'must not be restored', 'sensitive allergy'
        )`;
      await tx`INSERT INTO public.account_deletions (supabase_user_id, profile_ids, status, completed_at)
        VALUES (${ids.deletedAccount}, ARRAY[${ids.deletedAccount}::uuid], 'completed', now())`;
    });

    const dryRun = await backfillCanonicalEvents(client, false);
    const fixture = (report: Awaited<ReturnType<typeof backfillCanonicalEvents>>) => fixtureOrgReport(report, ids.org);
    expect(fixture(dryRun)).toMatchObject({
      mappings: {
        camp_years: { mapped: 1, unresolved: 2 },
        member_camp_years: { mapped: 1, unresolved: 1, excluded: 1 },
        summer_camp_events: { mapped: 0, unresolved: 1 },
        summer_camp_rsvps: { mapped: 1, unresolved: 0, excluded: 1 },
      },
      unresolvedMappings: 4,
    });
    // The run-wide fields keep their shape and are the per-org sums (playa-0i3qp.11.80).
    expect(Object.keys(dryRun)).toEqual(["mappings", "cutover", "byOrg"]);
    expect(dryRun.mappings).toEqual(sumOrgMappings(dryRun.byOrg));
    const unresolvedTotal = Object.values(dryRun.byOrg).reduce((sum, org) => sum + org.unresolvedMappings, 0);
    expect(dryRun.cutover).toEqual({ ready: false, unresolvedMappings: unresolvedTotal });
    expect(
      await client`SELECT count(*)::int AS count FROM public.events
      WHERE org_id = ${ids.org} AND slug <> 'regional-source'`,
    ).toMatchObject([{ count: 0 }]);

    const firstRun = await backfillCanonicalEvents(client, true);
    const secondRun = await backfillCanonicalEvents(client, true);
    expect(fixture(secondRun)).toEqual(fixture(firstRun));

    const events = await client<{ id: string; slug: string }[]>`
      SELECT id, slug FROM public.events WHERE org_id = ${ids.org} AND slug <> 'regional-source' ORDER BY slug`;
    expect(events).toHaveLength(4);
    expect(events.map((row) => row.id)).toContain(ids.weekend);
    expect(events.every((row) => !row.slug.includes("--"))).toBe(true);
    const activeCamp = await client<
      { status: string; timezone: string | null; target_event_id: string; blocking_reason: string }[]
    >`
      SELECT e.status, e.timezone, m.target_event_id, m.blocking_reason
      FROM public.event_migration_mappings m
      JOIN public.events e ON e.org_id = m.org_id AND e.id = m.target_event_id
      WHERE m.source_table = 'camp_years' AND m.org_id = ${ids.org} AND m.source_key = ${String(year)}`;
    expect(activeCamp).toEqual([
      {
        status: "draft",
        timezone: null,
        target_event_id: expect.any(String),
        blocking_reason: "active_camp_year_requires_validated_event_dates_and_timezone",
      },
    ]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'camp_years' AND org_id = ${ids.org} AND source_key = ${String(year + 1)}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "rollover_source_year_matches_target_year" }]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'summer_camp_rsvps' AND org_id = ${ids.org} AND source_key = ${ids.deletedRsvp}`,
    ).toEqual([{ status: "excluded", blocking_reason: "profile_account_deleted" }]);
    expect(
      await client`SELECT id FROM public.event_participations
      WHERE org_id = ${ids.org} AND profile_id = ${ids.deletedAccount}`,
    ).toEqual([]);
    const participation = await client<
      {
        status: string;
        attendance_response: string;
        arrival_date: string;
        departure_date: string;
      }[]
    >`
      SELECT status, attendance_response, arrival_date::text, departure_date::text FROM public.event_participations
      WHERE org_id = ${ids.org} AND id = ${ids.participation}`;
    expect(participation).toEqual([
      {
        status: "legacy_unknown",
        attendance_response: "undecided",
        arrival_date: "2036-09-02",
        departure_date: "2036-09-07",
      },
    ]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'member_camp_years' AND org_id = ${ids.org}
          AND source_key = ${ids.invertedDateParticipation}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "arrival_departure_dates_inverted" }]);
    expect(
      await client`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND id = ${ids.invertedDateParticipation}`,
    ).toHaveLength(0);
    const rollover = await client<{ source_event_id: string; prior_event_id: string; lessons_learned: string }[]>`
      SELECT current_event.source_event_id, prior_mapping.target_event_id AS prior_event_id, details.lessons_learned
      FROM public.event_migration_mappings current_mapping
      JOIN public.events current_event ON current_event.org_id = current_mapping.org_id AND current_event.id = current_mapping.target_event_id
      JOIN public.event_migration_mappings prior_mapping ON prior_mapping.org_id = current_mapping.org_id
        AND prior_mapping.source_table = 'camp_years' AND prior_mapping.source_key = ${String(year - 1)}
      JOIN public.legacy_camp_year_details details ON details.org_id = current_event.org_id AND details.event_id = current_event.id
      WHERE current_mapping.source_table = 'camp_years' AND current_mapping.org_id = ${ids.org}
        AND current_mapping.source_key = ${String(year)}`;
    expect(rollover).toHaveLength(1);
    expect(rollover[0]?.source_event_id).toBe(rollover[0]?.prior_event_id);
    expect(rollover[0]?.lessons_learned).toBe("Synthetic camp-year history");
    const memberMapping = await client<{ target_participation_id: string }[]>`
      SELECT target_participation_id FROM public.event_migration_mappings
      WHERE source_table = 'member_camp_years' AND org_id = ${ids.org} AND source_key = ${ids.participation}`;
    expect(memberMapping[0]?.target_participation_id).toBe(ids.participation);

    const details = await client<
      { ticket_notes: string; vehicle_pass_status: string; vehicle_pass_confirmation: string }[]
    >`
      SELECT d.ticket_notes, d.vehicle_pass_status, d.vehicle_pass_confirmation FROM public.camp_participation_details d
      JOIN public.event_participations p ON p.org_id = d.org_id AND p.event_id = d.event_id AND p.id = d.participation_id
      WHERE p.org_id = ${ids.org} AND p.id = ${ids.participation}`;
    expect(details).toEqual([
      {
        ticket_notes: "Synthetic ticket note",
        vehicle_pass_status: "have_pass",
        vehicle_pass_confirmation: "SYNTHETIC-PASS",
      },
    ]);
    const weekendDetails = await client<{ amount_paid: string; nights_attending: unknown }[]>`
      SELECT amount_paid::text, nights_attending FROM public.work_weekend_participation_details
      WHERE org_id = ${ids.org} AND participation_id = ${ids.rsvp}`;
    expect(weekendDetails).toEqual([{ amount_paid: "42.50", nights_attending: ["2036-06-12"] }]);

    const unresolvedFingerprint = await client<{ source_fingerprint: string }[]>`
      SELECT source_fingerprint FROM public.event_migration_mappings
      WHERE source_table = 'member_camp_years' AND org_id = ${ids.org} AND source_key = ${ids.invertedDateParticipation}`;
    await withLegacyAnnualSeed(
      client,
      (tx) => tx`UPDATE public.member_camp_years SET arrival_date = '2036-09-02', departure_date = '2036-09-07'
      WHERE id = ${ids.invertedDateParticipation} AND org_id = ${ids.org}`,
    );
    const correctedRun = await backfillCanonicalEvents(client, true);
    expect(fixture(correctedRun).mappings.member_camp_years).toEqual({ mapped: 2, unresolved: 0, excluded: 1 });
    const correctedMapping = await client<
      { status: string; blocking_reason: string | null; source_fingerprint: string }[]
    >`
      SELECT status, blocking_reason, source_fingerprint FROM public.event_migration_mappings
      WHERE source_table = 'member_camp_years' AND org_id = ${ids.org} AND source_key = ${ids.invertedDateParticipation}`;
    expect(correctedMapping).toEqual([
      { status: "mapped", blocking_reason: null, source_fingerprint: expect.any(String) },
    ]);
    expect(correctedMapping[0]?.source_fingerprint).not.toBe(unresolvedFingerprint[0]?.source_fingerprint);

    const summerFingerprint = await client<{ source_fingerprint: string }[]>`
      SELECT source_fingerprint FROM public.event_migration_mappings
      WHERE source_table = 'summer_camp_events' AND org_id = ${ids.org} AND source_key = ${ids.weekend}`;
    await client`UPDATE public.summer_camp_events SET name = '  '
      WHERE id = ${ids.weekend} AND org_id = ${ids.org}`;
    await backfillCanonicalEvents(client, true);
    expect(
      await client`SELECT status, target_event_id, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'summer_camp_events' AND org_id = ${ids.org} AND source_key = ${ids.weekend}`,
    ).toEqual([
      {
        status: "unresolved",
        target_event_id: ids.weekend,
        blocking_reason: "source_event_name_invalid_for_canonical_event",
      },
    ]);
    await client`UPDATE public.summer_camp_events
      SET name = 'Corrected work weekend', description = 'Corrected description', location = 'Corrected location',
          start_date = '2036-06-13', end_date = '2036-06-15', max_attendees = 42
      WHERE id = ${ids.weekend} AND org_id = ${ids.org}`;
    const correctedSummerRun = await backfillCanonicalEvents(client, true);
    expect(fixture(correctedSummerRun).mappings.summer_camp_events).toEqual({ mapped: 0, unresolved: 1, excluded: 0 });
    expect(
      await client`
      SELECT slug, name, description, location, start_date::text, end_date::text, capacity
      FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.weekend}`,
    ).toEqual([
      {
        slug: `corrected-work-weekend-${ids.weekend.slice(0, 8)}`,
        name: "Corrected work weekend",
        description: "Corrected description",
        location: "Corrected location",
        start_date: "2036-06-13",
        end_date: "2036-06-15",
        capacity: 42,
      },
    ]);
    const correctedSummerMapping = await client<{ status: string; source_fingerprint: string }[]>`
      SELECT status, source_fingerprint FROM public.event_migration_mappings
      WHERE source_table = 'summer_camp_events' AND org_id = ${ids.org} AND source_key = ${ids.weekend}`;
    expect(correctedSummerMapping[0]?.status).toBe("unresolved");
    expect(correctedSummerMapping[0]?.source_fingerprint).not.toBe(summerFingerprint[0]?.source_fingerprint);

    await withLegacyAnnualSeed(
      client,
      (tx) => tx`UPDATE public.camp_years SET status = 'finalized', finalized_at = '2036-09-20T12:00:00Z'
      WHERE org_id = ${ids.org} AND year = ${year}`,
    );
    const finalizedRun = await backfillCanonicalEvents(client, true);
    expect(fixture(finalizedRun).mappings.camp_years).toMatchObject({ mapped: 2, unresolved: 1 });
    expect(
      await client`
      SELECT e.status, e.archived_at::text, m.status AS mapping_status, m.blocking_reason
      FROM public.events e
      JOIN public.event_migration_mappings m ON m.org_id = e.org_id AND m.target_event_id = e.id
      WHERE m.source_table = 'camp_years' AND m.org_id = ${ids.org} AND m.source_key = ${String(year)}`,
    ).toEqual([
      {
        status: "archived",
        archived_at: "2036-09-20 12:00:00+00",
        mapping_status: "mapped",
        blocking_reason: null,
      },
    ]);

    await withLegacyAnnualSeed(
      client,
      (tx) => tx`UPDATE public.member_camp_years SET ticket_notes = 'Changed after mapping'
      WHERE id = ${ids.participation} AND org_id = ${ids.org}`,
    );
    await expect(backfillCanonicalEvents(client, true)).rejects.toThrow("Legacy source changed after mapping");
  });
});
