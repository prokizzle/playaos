// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as schema from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Writer Camp', ${`writer-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.member}, ${`writer-${ids.member}@events.invalid`}),
        (${ids.newcomer}, ${`writer-${ids.newcomer}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.member}, ${ids.org}, ${ids.member}, ${ids.member.slice(0, 12)}, 'member', 'active'),
        (${ids.newcomer}, ${ids.org}, ${ids.newcomer}, ${ids.newcomer.slice(0, 12)}, 'member', 'active')`;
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
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.member}, ${ids.newcomer})`;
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
    await client`UPDATE public.member_camp_years SET arrival_date = '2036-08-20', updated_at = now() - interval '1 day'
      WHERE org_id = ${ids.org} AND user_id = ${ids.member} AND year = ${year}`;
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
