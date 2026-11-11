// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { AnnualEventField } from "./field-map";
import type { ParticipationPatch } from "./write";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_PARTICIPATION_WRITER_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_PARTICIPATION_WRITER_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const db = client ? drizzle(client, { schema }) : null;

const ids = {
  org: randomUUID(),
  member: randomUUID(),
  newcomer: randomUUID(),
  mirror: randomUUID(),
  participationMirror: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  eventC: randomUUID(),
  eventD: randomUUID(),
  participationA: randomUUID(),
  participationB: randomUUID(),
};
const year = 2036;
const ambiguousYear = 2037;

const { writeParticipation } = await import("./write");
const {
  ANNUAL_CAMP_DETAILS_FIELDS,
  ANNUAL_IDENTITY_FIELDS,
  ANNUAL_PARTICIPATION_FIELDS,
  ANNUAL_TO_CAMP_DETAILS,
  ANNUAL_TO_PARTICIPATION,
  toSnakeCase,
} = await import("./field-map");

function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!db) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return db.transaction((tx) => fn(tx as unknown as Tx));
}

async function participation(eventId: string, profileId = ids.member) {
  if (!client) throw new Error("no database");
  const rows = await client<
    {
      id: string;
      status: string;
      attendance_response: string | null;
      arrival_date: string | null;
      departure_date: string | null;
      is_build_crew: boolean | null;
      ticket_status: string | null;
    }[]
  >`
    SELECT p.id, p.status, p.attendance_response, p.arrival_date::text, p.departure_date::text,
      d.is_build_crew, d.ticket_status::text
    FROM public.event_participations p
    LEFT JOIN public.camp_participation_details d
      ON d.org_id = p.org_id AND d.event_id = p.event_id AND d.participation_id = p.id
    WHERE p.org_id = ${ids.org} AND p.event_id = ${eventId} AND p.profile_id = ${profileId}`;
  return rows[0];
}

async function annual(forYear: number, profileId = ids.member) {
  if (!client) throw new Error("no database");
  const rows = await client<
    { attendance_response: string | null; arrival_date: string | null; is_build_week: boolean | null }[]
  >`
    SELECT attendance_response, arrival_date::text, is_build_week FROM public.member_camp_years
    WHERE org_id = ${ids.org} AND user_id = ${profileId} AND year = ${forYear}`;
  return rows[0];
}

describe.skipIf(!client)("shared participation writer — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Writer Camp', ${`writer-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.member}, ${`writer-${ids.member}@events.invalid`}),
        (${ids.newcomer}, ${`writer-${ids.newcomer}@events.invalid`}),
        (${ids.mirror}, ${`writer-${ids.mirror}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.member}, ${ids.org}, ${ids.member}, ${ids.member.slice(0, 12)}, 'member', 'active'),
        (${ids.newcomer}, ${ids.org}, ${ids.newcomer}, ${ids.newcomer.slice(0, 12)}, 'member', 'active'),
        (${ids.mirror}, ${ids.org}, ${ids.mirror}, ${ids.mirror.slice(0, 12)}, 'member', 'active')`;
      // A is the 2036 main event (legacy mapping). B starts in 2036 but is not mapped.
      // C and D are both mapped to 2037, so 2037 has no single main event.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date) VALUES
        (${ids.eventA}, ${ids.org}, 'main-2036', 'Main 2036', 'draft', NULL),
        (${ids.eventB}, ${ids.org}, 'regional-2036', 'Regional 2036', 'draft', '2036-06-01'),
        (${ids.eventC}, ${ids.org}, 'first-2037', 'First 2037', 'draft', NULL),
        (${ids.eventD}, ${ids.org}, 'second-2037', 'Second 2037', 'draft', NULL)`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status) VALUES
        (${ids.org}, ${ids.eventA}, ${year}, 'active'),
        (${ids.org}, ${ids.eventC}, ${ambiguousYear}, 'active'),
        (${ids.org}, ${ids.eventD}, ${ambiguousYear}, 'active')`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response, arrival_date)
        VALUES (${ids.org}, ${ids.member}, ${year}, 'undecided', '2036-08-20')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date) VALUES
        (${ids.participationA}, ${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed', 'undecided', '2036-08-20', '2036-09-01'),
        (${ids.participationB}, ${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed', NULL, NULL, '2036-06-03')`;
      await tx`INSERT INTO public.camp_participation_details (org_id, event_id, participation_id, is_build_crew)
        VALUES (${ids.org}, ${ids.eventA}, ${ids.participationA}, false)`;
      // The mirror member has the 2036 main event to itself, so the order and dual-read tests
      // (playa-0i3qp.11.5.9) leave the shared member's rows as the other tests expect them.
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
        VALUES (${ids.org}, ${ids.mirror}, ${year}, 'undecided')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.participationMirror}, ${ids.org}, ${ids.eventA}, ${ids.mirror}, 'confirmed', 'undecided')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.member}, ${ids.newcomer}, ${ids.mirror})`;
    });
    await client.end();
  });

  it("an event-scope write for B never touches same-year A or the annual row", async () => {
    const beforeA = await participation(ids.eventA);
    const beforeAnnual = await annual(year);
    const result = await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.member, scope: { eventId: ids.eventB } },
        { attendanceResponse: "attending", arrivalDate: "2036-06-01", isBuildWeek: true },
        { create: false },
      ),
    );
    expect(result).toEqual({
      annualYear: null,
      event: { status: "written", eventId: ids.eventB, participationId: ids.participationB, created: false },
    });
    expect(await participation(ids.eventB)).toMatchObject({
      attendance_response: "attending",
      arrival_date: "2036-06-01",
      is_build_crew: true,
    });
    expect(await participation(ids.eventA)).toEqual(beforeA);
    expect(await annual(year)).toEqual(beforeAnnual);
  });

  it("a year-scope write with one mapped main event updates the annual row, participation and details", async () => {
    const result = await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.member, scope: { year } },
        { attendanceResponse: "attending", isBuildWeek: true },
        { create: false },
      ),
    );
    expect(result.event).toMatchObject({ status: "written", eventId: ids.eventA, created: false });
    expect(await annual(year)).toMatchObject({ attendance_response: "attending", is_build_week: true });
    expect(await participation(ids.eventA)).toMatchObject({ attendance_response: "attending", is_build_crew: true });
  });

  // playa-0i3qp.11.5.9: event participation is the authority and member_camp_years its derived
  // mirror. The trigger refuses any annual write for the member whose attendance the main event's
  // participation does not already hold, so the write passes only if the event side was written first.
  it("a year-scope write to a mapped year writes the event participation before the annual mirror", async () => {
    if (!client) throw new Error("no database");
    const fn = `pg_temp.annual_after_event_${ids.org.replaceAll("-", "")}`;
    await client.unsafe(`
      CREATE FUNCTION ${fn}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.org_id = '${ids.org}' AND NEW.user_id = '${ids.mirror}' AND NEW.year = ${year} AND NOT EXISTS (
          SELECT 1 FROM public.event_participations p
           WHERE p.org_id = NEW.org_id AND p.event_id = '${ids.eventA}' AND p.profile_id = NEW.user_id
             AND p.attendance_response IS NOT DISTINCT FROM NEW.attendance_response
        ) THEN
          RAISE EXCEPTION 'member_camp_years written before the event participation';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER annual_after_event_probe BEFORE INSERT OR UPDATE ON public.member_camp_years
        FOR EACH ROW EXECUTE FUNCTION ${fn}();`);
    try {
      const result = await inTx((tx) =>
        writeParticipation(
          tx,
          { orgId: ids.org, profileId: ids.mirror, scope: { year } },
          { attendanceResponse: "not_attending" },
          { create: false },
        ),
      );
      expect(result.event).toMatchObject({ status: "written", eventId: ids.eventA });
    } finally {
      await client.unsafe(`DROP TRIGGER annual_after_event_probe ON public.member_camp_years; DROP FUNCTION ${fn}();`);
    }
    expect(await participation(ids.eventA, ids.mirror)).toMatchObject({ attendance_response: "not_attending" });
    expect(await annual(year, ids.mirror)).toMatchObject({ attendance_response: "not_attending" });
  });

  // playa-0i3qp.11.5.9: every mirrored column, not a hand-picked few. MIRRORED comes from the
  // writer's field map, and the first assertion fails if a member_camp_years column is neither
  // mirrored nor row identity. The table holds no fee tier, shelter-fee or scholarship column;
  // dues live in payments.
  it("dual read: every mirrored annual column equals the main event's value after a year-scope write", async () => {
    if (!client) throw new Error("no database");
    const MIRRORED = [...ANNUAL_PARTICIPATION_FIELDS, ...ANNUAL_CAMP_DETAILS_FIELDS];
    const identity: readonly string[] = ANNUAL_IDENTITY_FIELDS;
    expect([...MIRRORED].sort()).toEqual(
      Object.keys(getTableColumns(schema.memberCampYears))
        .filter((column) => !identity.includes(column))
        .sort(),
    );

    // Typed over every mirrored field, so a column added to the map without a value here fails tsc.
    const patch: Required<Pick<ParticipationPatch, AnnualEventField>> = {
      attendanceResponse: "attending",
      arrivalDate: "2036-08-21",
      departureDate: "2036-09-03",
      isBuildWeek: true,
      isStrike: true,
      transportMode: "rv",
      ticketStatus: "have_ticket",
      ticketConfirmationNumber: "T-1",
      vehiclePassStatus: "have_pass",
      vehiclePassConfirmation: "V-1",
      ticketNotes: "will call",
      hasWillCallTicket: true,
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
      cookOrCleanPreference: "cook",
      arrivalTime: "morning",
      buildArrivalDate: "2036-08-15",
      burnerBusArrivalDate: "2036-08-21",
      burnerBusArrivalTime: "10:00:00",
      burnerAirArrivalDate: "2036-08-21",
      burnerAirArrivalTime: "11:00:00",
      privatePlaneArrivalDate: "2036-08-21",
      privatePlaneArrivalTime: "12:00:00",
      departureTime: "evening",
      departureTransportMode: "rv",
      burnerBusDepartureDate: "2036-09-03",
      burnerBusDepartureTime: "13:00:00",
      burnerAirDepartureDate: "2036-09-03",
      burnerAirDepartureTime: "14:00:00",
      privatePlaneDepartureDate: "2036-09-03",
      privatePlaneDepartureTime: "15:00:00",
      shelterWizardDone: true,
      containerService: "shipping",
      containerItemCount: 2,
      containerShippingNotes: "two bins",
    };
    await inTx((tx) =>
      writeParticipation(tx, { orgId: ids.org, profileId: ids.mirror, scope: { year } }, patch, { create: false }),
    );

    const [row] = await client<
      { annual: Record<string, unknown>; participation: Record<string, unknown>; details: Record<string, unknown> }[]
    >`
      SELECT to_jsonb(m) AS annual, to_jsonb(p) AS participation, to_jsonb(d) AS details
      FROM public.member_camp_years m
      JOIN public.event_participations p
        ON p.org_id = m.org_id AND p.event_id = ${ids.eventA} AND p.profile_id = m.user_id
      JOIN public.camp_participation_details d
        ON d.org_id = p.org_id AND d.event_id = p.event_id AND d.participation_id = p.id
      WHERE m.org_id = ${ids.org} AND m.user_id = ${ids.mirror} AND m.year = ${year}`;
    if (!row) throw new Error("no mapped-year row");
    const pairs = MIRRORED.map((field) => {
      const annual = row.annual[toSnakeCase(field)];
      const event =
        field in ANNUAL_TO_PARTICIPATION
          ? row.participation[toSnakeCase(ANNUAL_TO_PARTICIPATION[field as keyof typeof ANNUAL_TO_PARTICIPATION])]
          : row.details[toSnakeCase(ANNUAL_TO_CAMP_DETAILS[field as keyof typeof ANNUAL_TO_CAMP_DETAILS])];
      return { field, annual, event };
    });
    // Every column carries the fixture's value, so the comparison below is never null against null.
    expect(pairs.filter((pair) => pair.annual === null || pair.annual === undefined)).toEqual([]);
    expect(pairs.filter((pair) => pair.annual !== pair.event)).toEqual([]);
  });

  it("a year with two mapped events writes the annual row only and reports no mirror", async () => {
    const result = await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.member, scope: { year: ambiguousYear } },
        { attendanceResponse: "attending" },
        { create: "approved" },
      ),
    );
    expect(result).toEqual({ annualYear: ambiguousYear, event: { status: "skipped", reason: "ambiguous_main_event" } });
    expect(await annual(ambiguousYear)).toMatchObject({ attendance_response: "attending" });
    expect(await participation(ids.eventC)).toBeUndefined();
    expect(await participation(ids.eventD)).toBeUndefined();
  });

  it("create=false never makes a participation; create=approved makes a confirmed one", async () => {
    const skipped = await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.newcomer, scope: { eventId: ids.eventB } },
        { attendanceResponse: "attending" },
        { create: false },
      ),
    );
    expect(skipped.event).toEqual({ status: "skipped", reason: "no_participation", eventId: ids.eventB });
    expect(await participation(ids.eventB, ids.newcomer)).toBeUndefined();

    const created = await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.newcomer, scope: { year } },
        { attendanceResponse: "attending", ticketStatus: "have_ticket" },
        { create: "approved" },
      ),
    );
    expect(created.event).toMatchObject({ status: "written", eventId: ids.eventA, created: true });
    expect(await participation(ids.eventA, ids.newcomer)).toMatchObject({
      status: "confirmed",
      attendance_response: "attending",
      ticket_status: "have_ticket",
    });
  });

  it("respects arrival <= departure on both paths", async () => {
    const beforeB = await participation(ids.eventB);
    await expect(
      inTx((tx) =>
        writeParticipation(
          tx,
          { orgId: ids.org, profileId: ids.member, scope: { eventId: ids.eventB } },
          { arrivalDate: "2036-06-10" },
          { create: false },
        ),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await participation(ids.eventB)).toEqual(beforeB);

    // playa-0i3qp.11.2.36: the year scope refuses it too. The annual row used to keep the inverted
    // date while the mirror dropped it from the event.
    const beforeAnnual = await annual(year);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await expect(
        inTx((tx) =>
          writeParticipation(
            tx,
            { orgId: ids.org, profileId: ids.member, scope: { year } },
            { arrivalDate: "2036-09-05" },
            { create: false },
          ),
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    } finally {
      warn.mockRestore();
    }
    expect(await annual(year)).toEqual(beforeAnnual);
    expect(await participation(ids.eventA)).toMatchObject({ arrival_date: "2036-08-20", departure_date: "2036-09-01" });
  });

  it.each([
    ["event", () => ({ eventId: ids.eventA })],
    ["year", () => ({ year })],
  ])("refuses noncanonical dates in the %s scope and writes nothing (playa-0i3qp.11.2.36)", async (_label, scope) => {
    const before = { annual: await annual(year), event: await participation(ids.eventA) };
    // "2036-9-02" sorts after "2036-09-01" as text, so a text compare let this inverted pair pass:
    // Postgres then raised the event's check constraint (a 500), or stored it in the annual row.
    for (const patch of [
      { arrivalDate: "2036-09-03", departureDate: "2036-9-02" },
      { departureDate: "09/02/2036" },
      { burnerBusArrivalDate: "2036-02-30" },
    ]) {
      await expect(
        inTx((tx) =>
          writeParticipation(tx, { orgId: ids.org, profileId: ids.member, scope: scope() }, patch, { create: false }),
        ),
      ).rejects.toMatchObject({ code: "VALIDATION" });
    }
    expect({ annual: await annual(year), event: await participation(ids.eventA) }).toEqual(before);
  });

  it("an event-scope details write keeps a newer event date from losing to a stale annual one", async () => {
    if (!client) throw new Error("no database");
    // The annual date is older than the event's, which an event-only path wrote later.
    await withLegacyAnnualSeed(
      client,
      (tx) => tx`UPDATE public.member_camp_years SET arrival_date = '2036-08-20', updated_at = now() - interval '1 day'
      WHERE org_id = ${ids.org} AND user_id = ${ids.member} AND year = ${year}`,
    );
    await client`UPDATE public.event_participations SET arrival_date = '2036-08-22'
      WHERE org_id = ${ids.org} AND id = ${ids.participationA}`;

    await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.member, scope: { eventId: ids.eventA } },
        { ticketStatus: "have_ticket" },
        { create: false },
      ),
    );
    expect(await annual(year)).toMatchObject({ arrival_date: "2036-08-22" });

    await inTx((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.member, scope: { year } },
        { attendanceResponse: "attending" },
        { create: false },
      ),
    );
    expect(await participation(ids.eventA)).toMatchObject({ arrival_date: "2036-08-22", ticket_status: "have_ticket" });
    expect(await annual(year)).toMatchObject({ arrival_date: "2036-08-22" });
  });

  it("returns 404 for another organization's event", async () => {
    await expect(
      inTx((tx) =>
        writeParticipation(
          tx,
          { orgId: randomUUID(), profileId: ids.member, scope: { eventId: ids.eventA } },
          { attendanceResponse: "attending" },
          { create: "approved" },
        ),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
