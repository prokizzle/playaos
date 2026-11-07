// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The event readiness dashboard against real rows: one camp at three same-year festivals plus a
 * nonprofit event. Counts reconcile with their drilldowns, a change in event A leaves event B
 * unchanged, legacy null-event signups count through their parent shift, and another org's event
 * is not found. Runs only against an isolated local Supabase database: set
 * REQUIRE_EVENT_DASHBOARD_TESTS=1.
 */
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_DASHBOARD_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_DASHBOARD_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const id = () => randomUUID();
const ids = {
  camp: id(),
  nonprofit: id(),
  eventA: id(),
  eventB: id(),
  eventD: id(),
  eventOld: id(),
  eventE: id(),
  returner: id(),
  newbie: id(),
  pending: id(),
  waitlisted: id(),
  declined: id(),
  cancelled: id(),
  volunteer: id(),
  campType: id(),
  npType: id(),
  orientation: id(),
  intro: id(),
  optional: id(),
  waiver: id(),
  limitedShift: id(),
  unlimitedShift: id(),
  draftShift: id(),
  shiftB: id(),
  shiftE: id(),
};
const campProfiles = [ids.returner, ids.newbie, ids.pending, ids.waitlisted, ids.declined, ids.cancelled];
const allProfiles = [...campProfiles, ids.volunteer];
const orgs = [ids.camp, ids.nonprofit];
const NOW = new Date("2036-01-01T00:00:00Z");

const { getEventDashboardSummary, listEventDashboardRoster, parseEventRosterFilter } = await import(
  "./event-dashboard"
);
const { NotFoundError } = await import("@playa-os/portal-infra/errors/errors");

const campA = { orgId: ids.camp, eventId: ids.eventA };
const campB = { orgId: ids.camp, eventId: ids.eventB };

async function seed(sql: postgres.Sql) {
  await sql.begin(async (tx) => {
    await tx`INSERT INTO public.organizations (id, name, slug) VALUES
      (${ids.camp}, 'Dashboard Camp', ${`dash-camp-${ids.camp}`}),
      (${ids.nonprofit}, 'Dashboard Nonprofit', ${`dash-np-${ids.nonprofit}`})`;
    for (const profileId of allProfiles) {
      const orgId = profileId === ids.volunteer ? ids.nonprofit : ids.camp;
      const email = `dash-${profileId}@events.invalid`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${profileId}, ${email})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, email, first_name, last_name)
        VALUES (${profileId}, ${orgId}, ${profileId}, ${profileId.slice(0, 12)}, 'member', 'active', ${email}, ${profileId}, '')`;
    }
    await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
      (${ids.eventOld}, ${ids.camp}, 'old-2035', 'Old 2035', 'published', '2035-08-25', '2035-09-01', 'America/Los_Angeles'),
      (${ids.eventA}, ${ids.camp}, 'fest-a-2036', 'Fest A', 'published', '2036-06-01', '2036-06-05', 'America/Los_Angeles'),
      (${ids.eventB}, ${ids.camp}, 'fest-b-2036', 'Fest B', 'published', '2036-08-25', '2036-09-01', 'America/Los_Angeles'),
      (${ids.eventD}, ${ids.camp}, 'fest-d-2036', 'Fest D', 'draft', '2036-10-01', '2036-10-04', NULL),
      (${ids.eventE}, ${ids.nonprofit}, 'drive-2036', 'Food drive', 'published', '2036-06-01', '2036-06-03', 'America/New_York')`;
    await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
      (${ids.camp}, ${ids.eventOld}, ${ids.returner}, 'confirmed', 'attending'),
      (${ids.camp}, ${ids.eventA}, ${ids.returner}, 'confirmed', 'attending'),
      (${ids.camp}, ${ids.eventA}, ${ids.newbie}, 'confirmed', 'attending'),
      (${ids.camp}, ${ids.eventA}, ${ids.pending}, 'pending', NULL),
      (${ids.camp}, ${ids.eventA}, ${ids.waitlisted}, 'waitlisted', NULL),
      (${ids.camp}, ${ids.eventA}, ${ids.declined}, 'declined', NULL),
      (${ids.camp}, ${ids.eventA}, ${ids.cancelled}, 'cancelled', NULL),
      (${ids.camp}, ${ids.eventB}, ${ids.returner}, 'confirmed', 'attending'),
      (${ids.camp}, ${ids.eventB}, ${ids.newbie}, 'pending', NULL),
      (${ids.nonprofit}, ${ids.eventE}, ${ids.volunteer}, 'confirmed', 'attending')`;
    await tx`INSERT INTO public.event_requirements
      (id, org_id, event_id, title, required, first_timer_only, template_version, sort_order) VALUES
      (${ids.orientation}, ${ids.camp}, ${ids.eventA}, 'Orientation', true, false, 2, 1),
      (${ids.intro}, ${ids.camp}, ${ids.eventA}, 'First-timer intro', true, true, 1, 2),
      (${ids.optional}, ${ids.camp}, ${ids.eventA}, 'Optional reading', false, false, 1, 3),
      (${ids.waiver}, ${ids.camp}, ${ids.eventB}, 'Waiver', true, false, 1, 1)`;
    // Returner skips the first-timer intro; newbie's orientation is a stale version.
    await tx`INSERT INTO public.event_requirement_completions
      (org_id, event_id, requirement_id, profile_id, requirement_version) VALUES
      (${ids.camp}, ${ids.eventA}, ${ids.orientation}, ${ids.returner}, 2),
      (${ids.camp}, ${ids.eventA}, ${ids.orientation}, ${ids.newbie}, 1),
      (${ids.camp}, ${ids.eventA}, ${ids.intro}, ${ids.newbie}, 1),
      (${ids.camp}, ${ids.eventA}, ${ids.orientation}, ${ids.pending}, 2),
      (${ids.camp}, ${ids.eventA}, ${ids.intro}, ${ids.pending}, 1),
      (${ids.camp}, ${ids.eventB}, ${ids.waiver}, ${ids.returner}, 1)`;
    await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES
      (${ids.campType}, ${ids.camp}, 'Greeter'), (${ids.npType}, ${ids.nonprofit}, 'Packer')`;
    await tx`INSERT INTO public.shifts
      (id, org_id, event_id, shift_type_id, shift_date, start_time, year, max_slots, is_published) VALUES
      (${ids.limitedShift}, ${ids.camp}, ${ids.eventA}, ${ids.campType}, '2036-06-02', '09:00', 2036, 3, true),
      (${ids.unlimitedShift}, ${ids.camp}, ${ids.eventA}, ${ids.campType}, '2036-06-03', '09:00', 2036, NULL, true),
      (${ids.draftShift}, ${ids.camp}, ${ids.eventA}, ${ids.campType}, '2036-06-04', '09:00', 2036, 2, false),
      (${ids.shiftB}, ${ids.camp}, ${ids.eventB}, ${ids.campType}, '2036-08-26', '09:00', 2036, 2, true),
      (${ids.shiftE}, ${ids.nonprofit}, ${ids.eventE}, ${ids.npType}, '2036-06-02', '09:00', 2036, 1, true)`;
    await tx`INSERT INTO public.shift_signups (org_id, shift_id, user_id, waitlisted_at) VALUES
      (${ids.camp}, ${ids.limitedShift}, ${ids.returner}, NULL),
      (${ids.camp}, ${ids.limitedShift}, ${ids.waitlisted}, now()),
      (${ids.camp}, ${ids.unlimitedShift}, ${ids.pending}, NULL),
      (${ids.camp}, ${ids.shiftB}, ${ids.returner}, NULL),
      (${ids.nonprofit}, ${ids.shiftE}, ${ids.volunteer}, NULL)`;
    // A legacy signup that kept a NULL event_id after its shift moved to event A.
    await tx`SET LOCAL session_replication_role = replica`;
    await tx`INSERT INTO public.shift_signups (org_id, event_id, shift_id, user_id)
      VALUES (${ids.camp}, NULL, ${ids.limitedShift}, ${ids.newbie})`;
    await tx`SET LOCAL session_replication_role = origin`;
  });
}

async function coverageViewFilled(sql: postgres.Sql, orgId: string, eventId: string): Promise<number> {
  const [row] = await sql<{ filled: number }[]>`SELECT filled_slots::int AS filled
    FROM public.event_shift_coverage_summary WHERE org_id = ${orgId} AND event_id = ${eventId}`;
  return row?.filled ?? -1;
}

describe.skipIf(!client)("event readiness dashboard — isolated local Supabase", () => {
  beforeAll(async () => {
    if (client) await seed(client);
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shift_signups WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.shifts WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.shift_types WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_requirement_completions WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_requirements WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.events WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
      await tx`DELETE FROM auth.users WHERE id IN ${tx(allProfiles)}`;
    });
    await client.end();
  });

  it("summarizes event A from its own rows, with legacy signups through the parent shift", async () => {
    const summary = await getEventDashboardSummary(campA, NOW);

    expect(summary.registrations).toEqual({
      total: 6,
      active: 4,
      byStatus: { pending: 1, confirmed: 2, waitlisted: 1, declined: 1, cancelled: 1, legacy_unknown: 0 },
    });
    expect(summary.readiness).toEqual({
      population: 4,
      requiredItems: 2,
      noRequiredItems: false,
      ready: 2,
      missing: 2,
    });
    expect(summary.staffing).toEqual({ confirmed: 2, confirmedWithoutShift: 0 });
    expect(summary.coverage).toMatchObject({
      totalShifts: 3,
      unpublishedShifts: 1,
      unlimitedShifts: 1,
      filledSeats: 3,
      waitlistedSignups: 1,
      uncoveredShifts: 1,
      openSeats: 1,
    });
    expect(summary.coverage.filledSeats).toBe(await coverageViewFilled(client as postgres.Sql, ids.camp, ids.eventA));
  });

  it("drills down to the same people the counts report", async () => {
    const missing = await listEventDashboardRoster(campA, parseEventRosterFilter({ prep: "missing" }));
    expect(missing.total).toBe(6);
    expect(missing.entries.map((row) => row.profileId).sort()).toEqual([ids.newbie, ids.waitlisted].sort());
    expect(missing.entries.find((row) => row.profileId === ids.newbie)?.prep?.missing).toEqual([
      { id: ids.orientation, title: "Orientation" },
    ]);

    const ready = await listEventDashboardRoster(campA, parseEventRosterFilter({ prep: "ready" }));
    expect(ready.entries.map((row) => row.profileId).sort()).toEqual([ids.returner, ids.pending].sort());
  });

  it("keeps same-year festivals separate and reports an empty event as zeros", async () => {
    const b = await getEventDashboardSummary(campB, NOW);
    expect(b.registrations.total).toBe(2);
    expect(b.readiness).toMatchObject({ population: 2, requiredItems: 1, ready: 1, missing: 1 });
    expect(b.coverage).toMatchObject({ totalShifts: 1, filledSeats: 1, openSeats: 1 });
    expect(b.coverage.filledSeats).toBe(await coverageViewFilled(client as postgres.Sql, ids.camp, ids.eventB));

    const d = await getEventDashboardSummary({ orgId: ids.camp, eventId: ids.eventD }, NOW);
    expect(d.registrations.total).toBe(0);
    expect(d.readiness).toMatchObject({ population: 0, noRequiredItems: true, ready: 0, missing: 0 });
    expect(d.coverage).toMatchObject({ totalShifts: 0, filledSeats: 0, openSeats: 0 });
  });

  it("isolates organizations: another org's event is not found and the nonprofit reads its own", async () => {
    await expect(getEventDashboardSummary({ orgId: ids.camp, eventId: ids.eventE }, NOW)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const e = await getEventDashboardSummary({ orgId: ids.nonprofit, eventId: ids.eventE }, NOW);
    expect(e.registrations.total).toBe(1);
    expect(e.readiness).toMatchObject({ population: 1, noRequiredItems: true, ready: 1 });
    expect(e.coverage).toMatchObject({ filledSeats: 1, openSeats: 0, uncoveredShifts: 0 });
  });

  it("changes event A's counts after volunteer actions in A while event B stays constant", async () => {
    const sql = client as postgres.Sql;
    const bBefore = await getEventDashboardSummary(campB, NOW);

    await sql`INSERT INTO public.event_requirement_completions
      (org_id, event_id, requirement_id, profile_id, requirement_version) VALUES
      (${ids.camp}, ${ids.eventA}, ${ids.orientation}, ${ids.waitlisted}, 2),
      (${ids.camp}, ${ids.eventA}, ${ids.intro}, ${ids.waitlisted}, 1)`;
    await sql`UPDATE public.shift_signups SET canceled_at = now()
      WHERE org_id = ${ids.camp} AND shift_id = ${ids.limitedShift} AND user_id = ${ids.returner}`;

    const a = await getEventDashboardSummary(campA, NOW);
    expect(a.readiness).toMatchObject({ ready: 3, missing: 1 });
    expect(a.staffing).toEqual({ confirmed: 2, confirmedWithoutShift: 1 });
    expect(a.coverage).toMatchObject({ filledSeats: 2, openSeats: 2 });
    expect(a.coverage.filledSeats).toBe(await coverageViewFilled(sql, ids.camp, ids.eventA));

    const withoutShift = await listEventDashboardRoster(
      campA,
      parseEventRosterFilter({ status: "confirmed", shift: "none" }),
    );
    expect(withoutShift.entries.map((row) => row.profileId)).toEqual([ids.returner]);

    expect(await getEventDashboardSummary(campB, NOW)).toEqual(bBefore);
  });
});
