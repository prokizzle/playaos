// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { EventFullError } from "@playa-os/portal-infra/errors";
import { sql as drizzleSql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("../email/client", () => ({
  sendBulkEmails: vi.fn().mockResolvedValue(undefined),
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

/**
 * Approving an application writes the member's participation through the shared participation
 * writer (playa-0i3qp.11.5.3, ADR-128/132), on an isolated local Postgres:
 *
 * - An event application creates one confirmed participation for its event, none for a sibling
 *   event, and no member_camp_years row of its own. Only the writer's ADR-128 mirror writes one,
 *   when the event is its year's single legacy-mapped main event.
 * - An annual application writes the annual row and, through the mirror, a confirmed participation
 *   on the year's main event.
 * - The approval only fills values the member has not set, so re-applying it changes nothing.
 * - An approval that races an admin participation edit for the same member neither deadlocks nor
 *   loses the edit.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 6, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { transitionApplicationForOrg } = await import("./transition");
const { writeParticipation } = await import("../participation/write");
const { EVENT_WAITLIST_DECIDED_MESSAGE, waitlistApplicantForEvent } = await import("./event-waitlist");

/** Two unmapped events share this year: neither is a main event. */
const SHARED_YEAR = 2041;
/** One event maps to this year: it is the year's main event. */
const MAIN_YEAR = 2042;
/** A full main event (capacity 1, its seat taken) maps to this year. */
const FULL_MAIN_YEAR = 2043;

const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  mainEvent: randomUUID(),
  sharedApplicant: randomUUID(),
  mainApplicant: randomUUID(),
  annualApplicant: randomUUID(),
  presetApplicant: randomUUID(),
  racedApplicant: randomUUID(),
  pendingApplicant: randomUUID(),
  waitlistedApplicant: randomUUID(),
  carriedApplicant: randomUUID(),
  reconciledApplicant: randomUUID(),
  annualFillApplicant: randomUUID(),
  fullEvent: randomUUID(),
  fullHolder: randomUUID(),
  fullApplicant: randomUUID(),
  fullMainEvent: randomUUID(),
  fullMainHolder: randomUUID(),
  fullAnnualApplicant: randomUUID(),
  commitmentApplicant: randomUUID(),
  reusableCommitment: randomUUID(),
  waitlistEvent: randomUUID(),
  waitlistHolder: randomUUID(),
  waitlistFullApplicant: randomUUID(),
};
const applicationIds = {
  shared: randomUUID(),
  main: randomUUID(),
  annual: randomUUID(),
  preset: randomUUID(),
  raced: randomUUID(),
  pending: randomUUID(),
  waitlisted: randomUUID(),
  carried: randomUUID(),
  reconciled: randomUUID(),
  annualFill: randomUUID(),
  full: randomUUID(),
  fullAnnual: randomUUID(),
  commitment: randomUUID(),
  waitlistFull: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

function approve(applicationId: string) {
  if (!db) throw new Error("no database");
  return transitionApplicationForOrg({ db, orgId: ids.org, applicationId, to: "approved", actorProfileId: ids.admin });
}

interface ParticipationRow {
  event_id: string;
  status: string;
  attendance_response: string | null;
  arrival_date: string | null;
  ticket_status: string | null;
  is_build_crew: boolean | null;
  is_strike_crew: boolean | null;
}

function participations(profileId: string) {
  return sql()<ParticipationRow[]>`
    SELECT p.event_id, p.status, p.attendance_response, p.arrival_date::text AS arrival_date,
      d.ticket_status, d.is_build_crew, d.is_strike_crew
    FROM public.event_participations p
    LEFT JOIN public.camp_participation_details d
      ON d.org_id = p.org_id AND d.event_id = p.event_id AND d.participation_id = p.id
    WHERE p.org_id = ${ids.org} AND p.profile_id = ${profileId}
    ORDER BY p.event_id`;
}

function annualRows(profileId: string) {
  return sql()<{ year: number; ticket_status: string | null; is_build_week: boolean | null }[]>`
    SELECT year, ticket_status, is_build_week FROM public.member_camp_years
    WHERE org_id = ${ids.org} AND user_id = ${profileId} ORDER BY year`;
}

function isDeadlock(error: unknown): boolean {
  for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause) {
    if ((current as { code?: string }).code === "40P01") return true;
  }
  return false;
}

describe.skipIf(!enabled)("application approval writes the event participation (playa-0i3qp.11.5.3)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Approval Camp', ${`approval-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active')`;
      for (const id of [
        ids.sharedApplicant,
        ids.mainApplicant,
        ids.annualApplicant,
        ids.presetApplicant,
        ids.racedApplicant,
        ids.pendingApplicant,
        ids.waitlistedApplicant,
        ids.carriedApplicant,
        ids.reconciledApplicant,
        ids.annualFillApplicant,
        ids.fullHolder,
        ids.fullApplicant,
        ids.fullMainHolder,
        ids.fullAnnualApplicant,
        ids.commitmentApplicant,
        ids.waitlistHolder,
        ids.waitlistFullApplicant,
      ]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'applicant', 'interviewed')`;
      }
      await tx`INSERT INTO public.camp_years (org_id, year, status)
        VALUES (${ids.org}, ${SHARED_YEAR}, 'active'), (${ids.org}, ${MAIN_YEAR}, 'finalized'),
          (${ids.org}, ${FULL_MAIN_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES
          (${ids.eventA}, ${ids.org}, ${`a-${ids.eventA}`}, 'Event A', 'published',
            ${`${SHARED_YEAR}-06-01`}, ${`${SHARED_YEAR}-06-05`}, 'UTC'),
          (${ids.eventB}, ${ids.org}, ${`b-${ids.eventB}`}, 'Event B', 'published',
            ${`${SHARED_YEAR}-09-01`}, ${`${SHARED_YEAR}-09-05`}, 'UTC'),
          (${ids.mainEvent}, ${ids.org}, ${`main-${ids.mainEvent}`}, 'Main', 'published',
            ${`${MAIN_YEAR}-08-25`}, ${`${MAIN_YEAR}-09-01`}, 'UTC')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, capacity)
        VALUES
          (${ids.fullEvent}, ${ids.org}, ${`full-${ids.fullEvent}`}, 'Full', 'published',
            ${`${SHARED_YEAR}-10-01`}, ${`${SHARED_YEAR}-10-05`}, 'UTC', 1),
          (${ids.fullMainEvent}, ${ids.org}, ${`full-main-${ids.fullMainEvent}`}, 'Full Main', 'published',
            ${`${FULL_MAIN_YEAR}-08-25`}, ${`${FULL_MAIN_YEAR}-09-01`}, 'UTC', 1),
          (${ids.waitlistEvent}, ${ids.org}, ${`waitlist-${ids.waitlistEvent}`}, 'Waitlist', 'published',
            ${`${SHARED_YEAR}-11-01`}, ${`${SHARED_YEAR}-11-05`}, 'UTC', 1)`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.mainEvent}, ${MAIN_YEAR}, 'finalized'),
          (${ids.org}, ${ids.fullMainEvent}, ${FULL_MAIN_YEAR}, 'finalized')`;
      // A reusable org commitment: no event, no year (ADR-129).
      await tx`INSERT INTO public.commitments (id, org_id, event_id, year, name, display_name, data_type)
        VALUES (${ids.reusableCommitment}, ${ids.org}, NULL, NULL, 'build_days', 'Build days', 'integer')`;
      await tx`INSERT INTO public.applications
        (id, org_id, user_id, year, event_id, status, agrees_to_principles, ticket_status, build_available, strike_available)
        VALUES
          (${applicationIds.shared}, ${ids.org}, ${ids.sharedApplicant}, ${SHARED_YEAR}, ${ids.eventA},
            'interviewed', true, 'have_ticket', true, false),
          (${applicationIds.main}, ${ids.org}, ${ids.mainApplicant}, ${MAIN_YEAR}, ${ids.mainEvent},
            'interviewed', true, 'looking', false, true),
          (${applicationIds.annual}, ${ids.org}, ${ids.annualApplicant}, ${MAIN_YEAR}, NULL,
            'interviewed', true, 'have_ticket', true, true),
          (${applicationIds.preset}, ${ids.org}, ${ids.presetApplicant}, ${SHARED_YEAR}, ${ids.eventA},
            'interviewed', true, 'looking', true, true),
          (${applicationIds.raced}, ${ids.org}, ${ids.racedApplicant}, ${SHARED_YEAR}, ${ids.eventA},
            'interviewed', true, 'have_ticket', true, false),
          (${applicationIds.pending}, ${ids.org}, ${ids.pendingApplicant}, ${SHARED_YEAR}, ${ids.eventA},
            'interviewed', true, NULL, NULL, NULL),
          (${applicationIds.waitlisted}, ${ids.org}, ${ids.waitlistedApplicant}, ${SHARED_YEAR}, ${ids.eventA},
            'interviewed', true, NULL, NULL, NULL),
          (${applicationIds.carried}, ${ids.org}, ${ids.carriedApplicant}, ${MAIN_YEAR}, ${ids.mainEvent},
            'interviewed', true, 'looking', NULL, NULL),
          (${applicationIds.reconciled}, ${ids.org}, ${ids.reconciledApplicant}, ${MAIN_YEAR}, ${ids.mainEvent},
            'interviewed', true, NULL, NULL, NULL),
          (${applicationIds.annualFill}, ${ids.org}, ${ids.annualFillApplicant}, ${MAIN_YEAR}, NULL,
            'interviewed', true, 'looking', true, NULL),
          (${applicationIds.full}, ${ids.org}, ${ids.fullApplicant}, ${SHARED_YEAR}, ${ids.fullEvent},
            'interviewed', true, 'have_ticket', NULL, NULL),
          (${applicationIds.fullAnnual}, ${ids.org}, ${ids.fullAnnualApplicant}, ${FULL_MAIN_YEAR}, NULL,
            'interviewed', true, 'have_ticket', NULL, NULL),
          (${applicationIds.waitlistFull}, ${ids.org}, ${ids.waitlistFullApplicant}, ${SHARED_YEAR}, ${ids.waitlistEvent},
            'interviewed', true, NULL, NULL, NULL)`;
      await tx`INSERT INTO public.applications
        (id, org_id, user_id, year, event_id, status, agrees_to_principles, commitment_values)
        VALUES (${applicationIds.commitment}, ${ids.org}, ${ids.commitmentApplicant}, ${SHARED_YEAR}, ${ids.eventA},
          'interviewed', true, ${JSON.stringify({ [ids.reusableCommitment]: 3 })}::jsonb)`;
      // The carried member answered the year before any event detail existed.
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, ticket_status)
        VALUES (${ids.org}, ${ids.carriedApplicant}, ${MAIN_YEAR}, 'have_ticket')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profile_edit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("approve for A creates one confirmed A participation, none for sibling B, and no annual row", async () => {
    const result = await approve(applicationIds.shared);

    expect(result).toMatchObject({ ok: true, value: { status: "approved" } });
    expect(await participations(ids.sharedApplicant)).toEqual([
      {
        event_id: ids.eventA,
        status: "confirmed",
        attendance_response: null,
        arrival_date: null,
        ticket_status: "have_ticket",
        is_build_crew: true,
        is_strike_crew: false,
      },
    ]);
    expect(await annualRows(ids.sharedApplicant)).toEqual([]);
  });

  it("approve for the year's main event creates its participation and the writer's annual mirror", async () => {
    const result = await approve(applicationIds.main);

    expect(result).toMatchObject({ ok: true });
    expect(await participations(ids.mainApplicant)).toMatchObject([
      { event_id: ids.mainEvent, status: "confirmed", ticket_status: "need_ticket", is_strike_crew: true },
    ]);
    expect(await annualRows(ids.mainApplicant)).toMatchObject([{ year: MAIN_YEAR, ticket_status: "need_ticket" }]);
  });

  it("an annual approval with a mapped main event writes the annual row and the main event participation", async () => {
    const result = await approve(applicationIds.annual);

    expect(result).toMatchObject({ ok: true });
    expect(await annualRows(ids.annualApplicant)).toEqual([
      { year: MAIN_YEAR, ticket_status: "have_ticket", is_build_week: true },
    ]);
    expect(await participations(ids.annualApplicant)).toMatchObject([
      { event_id: ids.mainEvent, status: "confirmed", ticket_status: "have_ticket", is_build_crew: true },
    ]);
  });

  it("only fills unset values, and a repeated approval changes nothing", async () => {
    // Arrange: the member already answered for event A.
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.presetApplicant, scope: { eventId: ids.eventA } },
        { ticketStatus: "have_ticket", isBuildWeek: false },
        { create: "approved" },
      ),
    );

    // Act
    const first = await approve(applicationIds.preset);
    const second = await approve(applicationIds.preset);

    // Assert: the member's answers stand; only the unset strike flag came from the application.
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: false, code: "invalid_transition" });
    expect(await participations(ids.presetApplicant)).toMatchObject([
      {
        event_id: ids.eventA,
        status: "confirmed",
        ticket_status: "have_ticket",
        is_build_crew: false,
        is_strike_crew: true,
      },
    ]);
    expect(await annualRows(ids.presetApplicant)).toEqual([]);
  });

  it("an approval racing an admin participation edit for the same member neither deadlocks nor loses the edit", async () => {
    if (!db) throw new Error("no database");
    // The admin edit as runWithOrgLock runs it: the org FOR UPDATE, then the participation writer.
    const adminEdit = db.transaction(async (tx) => {
      await tx.execute(drizzleSql`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`);
      return writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.racedApplicant, scope: { eventId: ids.eventA } },
        { attendanceResponse: "attending", arrivalDate: `${SHARED_YEAR}-06-01` },
        { create: "approved" },
      );
    });
    const approval = approve(applicationIds.raced);

    const [edit, approved] = await Promise.allSettled([adminEdit, approval]);

    expect(edit.status === "rejected" && isDeadlock(edit.reason)).toBe(false);
    expect(edit.status).toBe("fulfilled");
    expect(approved).toMatchObject({ status: "fulfilled", value: { ok: true } });
    expect(await participations(ids.racedApplicant)).toEqual([
      {
        event_id: ids.eventA,
        status: "confirmed",
        attendance_response: "attending",
        arrival_date: `${SHARED_YEAR}-06-01`,
        ticket_status: "have_ticket",
        is_build_crew: true,
        is_strike_crew: false,
      },
    ]);
  });

  // playa-0i3qp.11.59 inverts the #2351 pin: approving a waitlisted applicant admits them, so the
  // waitlisted row is confirmed and charged a seat (a full event refuses with EVENT_FULL instead).
  it("approval confirms a pending or waitlisted participation", async () => {
    // Arrange: one member registered for event A (pending), one an organizer waitlisted.
    if (!db) throw new Error("no database");
    for (const profileId of [ids.pendingApplicant, ids.waitlistedApplicant]) {
      await db.transaction((tx) =>
        writeParticipation(
          tx,
          { orgId: ids.org, profileId, scope: { eventId: ids.eventA } },
          {},
          { create: "pending" },
        ),
      );
    }
    await sql()`UPDATE public.event_participations SET status = 'waitlisted'
      WHERE org_id = ${ids.org} AND profile_id = ${ids.waitlistedApplicant}`;

    // Act
    const pending = await approve(applicationIds.pending);
    const waitlisted = await approve(applicationIds.waitlisted);

    // Assert
    expect(pending).toMatchObject({ ok: true });
    expect(waitlisted).toMatchObject({ ok: true });
    expect(await participations(ids.pendingApplicant)).toMatchObject([{ event_id: ids.eventA, status: "confirmed" }]);
    expect(await participations(ids.waitlistedApplicant)).toMatchObject([
      { event_id: ids.eventA, status: "confirmed" },
    ]);
  });

  it("keeps an annual answer the writer carries onto the main event (Copilot #2351)", async () => {
    // The member said have_ticket for the year; no event detail row exists yet.
    const result = await approve(applicationIds.carried);

    expect(result).toMatchObject({ ok: true });
    expect(await participations(ids.carriedApplicant)).toMatchObject([
      { event_id: ids.mainEvent, status: "confirmed", ticket_status: "have_ticket" },
    ]);
    expect(await annualRows(ids.carriedApplicant)).toMatchObject([{ year: MAIN_YEAR, ticket_status: "have_ticket" }]);
  });

  it("carries a newer annual answer onto a pending participation before confirming it (Copilot #2351)", async () => {
    // Arrange: the member registered (pending) saying undecided, then answered attending for the year.
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.reconciledApplicant, scope: { eventId: ids.mainEvent } },
        { attendanceResponse: "undecided" },
        { create: "pending" },
      ),
    );
    await withLegacyAnnualSeed(
      sql(),
      (tx) => tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
      VALUES (${ids.org}, ${ids.reconciledApplicant}, ${MAIN_YEAR}, 'attending')
      ON CONFLICT (user_id, year, org_id) DO UPDATE SET attendance_response = 'attending'`,
    );

    // Act: the application carries no values, so the writer gets an empty patch.
    const result = await approve(applicationIds.reconciled);

    // Assert: confirming moved updated_at, so the newer annual answer had to be carried first.
    expect(result).toMatchObject({ ok: true });
    expect(await participations(ids.reconciledApplicant)).toMatchObject([
      { event_id: ids.mainEvent, status: "confirmed", attendance_response: "attending" },
    ]);
  });

  it("an annual approval keeps a ticket the main event holds while the annual field is null (Copilot #2351)", async () => {
    // Arrange: the member said have_ticket on the main event; the annual field was later cleared.
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.annualFillApplicant, scope: { eventId: ids.mainEvent } },
        { ticketStatus: "have_ticket" },
        { create: "approved" },
      ),
    );
    await withLegacyAnnualSeed(
      sql(),
      (tx) => tx`UPDATE public.member_camp_years SET ticket_status = NULL
      WHERE org_id = ${ids.org} AND user_id = ${ids.annualFillApplicant} AND year = ${MAIN_YEAR}`,
    );

    // Act: the annual application says looking.
    const result = await approve(applicationIds.annualFill);

    // Assert: the event's have_ticket stands; only the unset build flag came from the application.
    expect(result).toMatchObject({ ok: true });
    expect(await participations(ids.annualFillApplicant)).toMatchObject([
      { event_id: ids.mainEvent, status: "confirmed", ticket_status: "have_ticket", is_build_crew: true },
    ]);
  });

  it("refuses an approval into a full event and writes nothing", async () => {
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.fullHolder, scope: { eventId: ids.fullEvent } },
        {},
        { create: "approved" },
      ),
    );

    const result = await approve(applicationIds.full);

    expect(result).toMatchObject({ ok: false, code: "event_full", error: EventFullError.MESSAGE });
    expect(await participations(ids.fullApplicant)).toEqual([]);
    const [application] = await sql()<{ status: string }[]>`
      SELECT status FROM public.applications WHERE id = ${applicationIds.full}`;
    expect(application?.status).toBe("interviewed");
  });

  it("refuses an annual approval whose main event is full, writing no annual row", async () => {
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.fullMainHolder, scope: { eventId: ids.fullMainEvent } },
        {},
        { create: "approved" },
      ),
    );

    const result = await approve(applicationIds.fullAnnual);

    expect(result).toMatchObject({ ok: false, code: "event_full", error: EventFullError.MESSAGE });
    expect(await participations(ids.fullAnnualApplicant)).toEqual([]);
    expect(await annualRows(ids.fullAnnualApplicant)).toEqual([]);
  });

  // playa-0i3qp.11.59: the organizer's answer to EVENT_FULL is the event waitlist. Approving the
  // waitlisted applicant then refuses while the event is full, and confirms them once a seat frees.
  it("waitlists a full event's applicant, refuses their approval while full, then confirms them", async () => {
    if (!db) throw new Error("no database");
    await db.transaction((tx) =>
      writeParticipation(
        tx,
        { orgId: ids.org, profileId: ids.waitlistHolder, scope: { eventId: ids.waitlistEvent } },
        {},
        { create: "approved" },
      ),
    );
    expect(await approve(applicationIds.waitlistFull)).toMatchObject({ ok: false, code: "event_full" });

    const waitlist = () =>
      waitlistApplicantForEvent({
        db,
        orgId: ids.org,
        applicationId: applicationIds.waitlistFull,
        editorProfileId: ids.admin,
      });
    expect(await waitlist()).toMatchObject({ eventId: ids.waitlistEvent, changed: true });
    expect(await waitlist()).toMatchObject({ changed: false });
    expect(await participations(ids.waitlistFullApplicant)).toMatchObject([
      { event_id: ids.waitlistEvent, status: "waitlisted" },
    ]);

    // Full: the waitlisted row is charged a seat, so the approval refuses and writes nothing.
    expect(await approve(applicationIds.waitlistFull)).toMatchObject({
      ok: false,
      code: "event_full",
      error: EventFullError.MESSAGE,
    });
    expect(await participations(ids.waitlistFullApplicant)).toMatchObject([{ status: "waitlisted" }]);
    const [held] = await sql()<{ status: string }[]>`
      SELECT status FROM public.applications WHERE id = ${applicationIds.waitlistFull}`;
    expect(held?.status).toBe("interviewed");

    // A seat frees: the same approval confirms the waitlisted participation.
    await sql()`UPDATE public.event_participations SET status = 'declined'
      WHERE org_id = ${ids.org} AND profile_id = ${ids.waitlistHolder}`;
    expect(await approve(applicationIds.waitlistFull)).toMatchObject({ ok: true, value: { status: "approved" } });
    expect(await participations(ids.waitlistFullApplicant)).toMatchObject([
      { event_id: ids.waitlistEvent, status: "confirmed" },
    ]);

    // Decided: a stale "Add to event waitlist" click on the approved application writes nothing.
    await expect(waitlist()).rejects.toThrow(EVENT_WAITLIST_DECIDED_MESSAGE);
    expect(await participations(ids.waitlistFullApplicant)).toMatchObject([{ status: "confirmed" }]);
  });

  it("refuses to put an annual applicant on an event waitlist", async () => {
    if (!db) throw new Error("no database");
    await expect(
      waitlistApplicantForEvent({
        db,
        orgId: ids.org,
        applicationId: applicationIds.fullAnnual,
        editorProfileId: ids.admin,
      }),
    ).rejects.toThrow("Only an event application can be added to the event waitlist");
  });

  it("seeds a reusable org commitment (no event, no year) on an event approval", async () => {
    const result = await approve(applicationIds.commitment);

    expect(result).toMatchObject({ ok: true });
    const rows = await sql()<{ commitment_id: string; event_id: string | null; value: unknown }[]>`
      SELECT commitment_id, event_id, value FROM public.member_commitments
      WHERE org_id = ${ids.org} AND member_id = ${ids.commitmentApplicant}`;
    expect(rows).toEqual([{ commitment_id: ids.reusableCommitment, event_id: ids.eventA, value: 3 }]);
  });
});
