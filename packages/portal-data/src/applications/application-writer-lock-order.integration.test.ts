// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../email/client", () => ({
  sendBulkEmails: vi.fn().mockResolvedValue(undefined),
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock("../notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: () => undefined,
}));

/**
 * The real application writers outside the admin actions keep the profile-first order, on an
 * isolated local Postgres (playa-0i3qp.11.2.33 PR3a review; context/knowledge/patterns/event-row-lock-order.md).
 *
 * Each case holds the applicant's profile the way the member application PATCH does (FOR UPDATE)
 * as an explicit barrier, then queues a transition behind it, then the writer:
 * - R-promote: `promoteToActive`. When it took the application FOR UPDATE before the profile, it
 *   held the application while waiting for the profile; the transition, first in line for the
 *   profile, then waited for the application (40P01).
 * - R-booking: `createInterviewBooking`, the same cycle through its application FOR UPDATE.
 * No sleeps: each step waits until the expected backends are blocked.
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
const { promoteToActive } = await import("../members/accounts-promote-to-active");
const { createInterviewBooking } = await import("../scheduling/booking");

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  interviewer: randomUUID(),
  bookingLink: randomUUID(),
  promoted: randomUUID(),
  promotedApplication: randomUUID(),
  booked: randomUUID(),
  bookedApplication: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once `count` other backends are blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, count = 1, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backend(s) blocked on the holder`);
}

/** Resolve once `count` backends wait on a lock, directly or behind another waiter. */
async function waitForLockWaiters(count: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND datname = current_database()`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backend(s) waiting on a lock`);
}

function waitlist(applicationId: string) {
  if (!db) throw new Error("no database");
  return transitionApplicationForOrg({
    db,
    orgId: ids.org,
    applicationId,
    to: "waitlisted",
    actorProfileId: ids.admin,
  });
}

/**
 * Hold `profileId` FOR UPDATE, queue a waitlist transition of `applicationId` behind it, then start
 * `writer` and wait until it is blocked too. Release the profile and return both results.
 */
async function raceBehindProfile<T>(profileId: string, applicationId: string, writer: () => Promise<T>) {
  const holder = await sql().reserve();
  try {
    await holder`BEGIN`;
    const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await holder`SELECT id FROM public.profiles WHERE id = ${profileId} FOR UPDATE`;

    const transition = waitlist(applicationId);
    transition.catch(() => undefined);
    await waitForBlockedBy(pid);
    const write = writer();
    write.catch(() => undefined);
    await waitForLockWaiters(2);

    await holder`COMMIT`;
    return { transition: await transition, write: await write };
  } finally {
    await holder`ROLLBACK`.catch(() => undefined);
    holder.release();
  }
}

describe.skipIf(!enabled)("application writers lock profiles before the application (playa-0i3qp.11.2.33)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Writer Lock Camp', ${`writer-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, first_name, last_name, email) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 8)}, 'admin', 'active', 'Admin', 'User', ${`admin-${ids.org}@example.test`}),
        (${ids.promoted}, ${ids.org}, ${ids.promoted.slice(0, 8)}, 'applicant', 'interviewed', 'Promoted', 'Person',
          ${`promoted-${ids.org}@example.test`}),
        (${ids.booked}, ${ids.org}, ${ids.booked.slice(0, 8)}, 'applicant', 'invite_sent', 'Booked', 'Person',
          ${`booked-${ids.org}@example.test`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'writer-lock', 'Writer Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.interviewers (id, user_id, org_id, is_active, scheduling_type, google_calendar_id)
        VALUES (${ids.interviewer}, ${ids.admin}, ${ids.org}, true, 'google', NULL)`;
      await tx`INSERT INTO public.booking_links (id, org_id, slug) VALUES (${ids.bookingLink}, ${ids.org}, ${`writer-lock-${ids.org}`})`;
      await tx`INSERT INTO public.applications
          (id, org_id, user_id, year, event_id, status, agrees_to_principles, assigned_interviewer_id) VALUES
        (${ids.promotedApplication}, ${ids.org}, ${ids.promoted}, ${YEAR}, ${ids.event}, 'interviewed', true, ${ids.admin}),
        (${ids.bookedApplication}, ${ids.org}, ${ids.booked}, ${YEAR}, ${ids.event}, 'invite_sent', true, ${ids.admin})`;
    });
  });

  beforeEach(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`DELETE FROM public.interview_bookings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.interview_bookings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.booking_links WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interviewers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("R-promote: promote-to-active and a transition on the same applicant both complete", async () => {
    const { transition, write } = await raceBehindProfile(ids.promoted, ids.promotedApplication, () =>
      promoteToActive(ids.org, [ids.promoted], { eventId: ids.event, year: YEAR }),
    );

    expect(transition).toMatchObject({ ok: true, value: { status: "waitlisted" } });
    expect(write).toEqual({ promoted: 1 });
    const [row] = await sql()<{ status: string }[]>`
      SELECT status FROM public.applications WHERE id = ${ids.promotedApplication}`;
    expect(row?.status).toBe("approved");
  });

  it("R-booking: an interview booking and a transition on the same applicant both complete", async () => {
    const { transition, write } = await raceBehindProfile(ids.booked, ids.bookedApplication, () =>
      createInterviewBooking({
        applicationId: ids.bookedApplication,
        orgId: ids.org,
        bookingLinkId: ids.bookingLink,
        interviewerId: ids.interviewer,
        candidateName: "Booked",
        candidateEmail: `booked-${ids.org}@example.test`,
        candidateTimezone: "America/Denver",
        startsAt: new Date(`${YEAR}-07-01T16:00:00.000Z`),
        endsAt: new Date(`${YEAR}-07-01T16:45:00.000Z`),
      }),
    );

    expect(transition).toMatchObject({ ok: true, value: { status: "waitlisted" } });
    expect(write).toMatchObject({ success: true });
  });
});
