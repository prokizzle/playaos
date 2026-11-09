// @vitest-environment node

/**
 * playa-0i3qp.11.2.39 (PR3b-A): an interview booking on an archived event is refused (ADR-132). The
 * check runs under the event's FOR SHARE lock inside the booking's transaction, after the slot and
 * profile locks, so a booking that starts while an archive is in flight waits for it and is refused.
 * A reschedule cancels the old booking in the same transaction, so a refused one keeps it. A cancel
 * stays allowed: interviewer time is an org-wide resource shared across events.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const { bookSlot, cancelBooking, rescheduleBooking } = await import("./bookings");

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2038;
const HALF_HOUR = 30 * 60_000;
const SLOT = `${YEAR}-08-20T15:00:00.000Z`;
const NEW_SLOT = `${YEAR}-08-21T15:00:00.000Z`;
const OTHER_SLOT = `${YEAR}-08-22T15:00:00.000Z`;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  applicant: randomUUID(),
  application: randomUUID(),
  interviewer: randomUUID(),
  link: randomUUID(),
  oldBooking: randomUUID(),
  otherBooking: randomUUID(),
};
const TOKEN = `archived-booking-${ids.org}`;

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the holder");
}

async function bookings() {
  return sql()<{ id: string; status: string | null; starts_at: Date }[]>`
    SELECT id, status, starts_at FROM public.interview_bookings WHERE org_id = ${ids.org} ORDER BY starts_at`;
}

/** The applicant already holds a confirmed booking at SLOT, as after a first booking. */
async function seedScheduled() {
  await sql().begin(async (tx) => {
    await tx`UPDATE public.applications SET status = 'interview_scheduled' WHERE id = ${ids.application}`;
    await tx`INSERT INTO public.interview_bookings
      (id, org_id, booking_link_id, application_id, interviewer_id, candidate_name, candidate_email,
        candidate_timezone, starts_at, ends_at, status)
      VALUES (${ids.oldBooking}, ${ids.org}, ${ids.link}, ${ids.application}, ${ids.interviewer}, 'Applicant',
        'applicant@example.com', 'UTC', ${SLOT}, ${new Date(Date.parse(SLOT) + HALF_HOUR).toISOString()}, 'confirmed')`;
  });
}

describe.skipIf(!client)("interview booking on an archived event (playa-0i3qp.11.2.39)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Archived booking', ${`archived-booking-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.applicant}, ${ids.org}, ${ids.applicant.slice(0, 12)}, 'applicant', 'invite_sent')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles)
        VALUES (${ids.application}, ${ids.org}, ${ids.applicant}, ${YEAR}, ${ids.event}, 'invite_sent', true)`;
      await tx`INSERT INTO public.interviewers (id, user_id, org_id, is_active)
        VALUES (${ids.interviewer}, ${ids.admin}, ${ids.org}, true)`;
      await tx`INSERT INTO public.booking_links (id, org_id, slug) VALUES (${ids.link}, ${ids.org}, 'interview')`;
      await tx`INSERT INTO public.interview_booking_tokens (org_id, application_id, booking_link_id, token)
        VALUES (${ids.org}, ${ids.application}, ${ids.link}, ${TOKEN})`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.interview_bookings WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.applications SET status = 'invite_sent' WHERE id = ${ids.application}`;
      await tx`UPDATE public.events SET status = 'published' WHERE id = ${ids.event}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.interview_bookings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interview_booking_tokens WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.booking_links WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interviewers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("books on a published event", async () => {
    await expect(
      bookSlot(dbAdmin, TOKEN, HALF_HOUR, { slotUtcStart: SLOT, name: "Applicant", email: "applicant@example.com" }),
    ).resolves.toMatchObject({ applicationStatus: "interview_scheduled" });
    expect(await bookings()).toHaveLength(1);
  });

  it("waits for an archive in flight, then refuses the booking and writes nothing", async () => {
    // Arrange: the holder archives the event and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

      // Act: the booking queues on the event's FOR SHARE behind the archive.
      const booking = bookSlot(dbAdmin, TOKEN, HALF_HOUR, {
        slotUtcStart: SLOT,
        name: "Applicant",
        email: "applicant@example.com",
      });
      booking.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the booking reads the committed archive. A check before the lock would have booked.
      await expect(booking).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(await bookings()).toEqual([]);
      const [app] = await sql()<{ status: string }[]>`
        SELECT status FROM public.applications WHERE id = ${ids.application}`;
      expect(app?.status).toBe("invite_sent");
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("keeps the old booking when an archived event refuses a reschedule", async () => {
    await seedScheduled();
    await sql()`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

    await expect(rescheduleBooking(dbAdmin, TOKEN, HALF_HOUR, NEW_SLOT)).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
    });
    expect(await bookings()).toEqual([expect.objectContaining({ id: ids.oldBooking, status: "confirmed" })]);
  });

  it("moves the booking in one transaction on a published event", async () => {
    await seedScheduled();

    await rescheduleBooking(dbAdmin, TOKEN, HALF_HOUR, NEW_SLOT);
    const rows = await bookings();
    expect(rows.map((row) => row.status)).toEqual(["cancelled", "confirmed"]);
    expect(rows[0]?.id).toBe(ids.oldBooking);
  });

  /**
   * The holder takes the application lock, commits `change`, and releases it while a reschedule
   * that read the old booking unlocked waits on that lock. Review of #2334 (Copilot 4510675832).
   */
  async function rescheduleRacing(change: (holder: postgres.ReservedSql) => Promise<unknown>) {
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.applications WHERE id = ${ids.application} FOR UPDATE`;
      await change(holder);

      const reschedule = rescheduleBooking(dbAdmin, TOKEN, HALF_HOUR, NEW_SLOT);
      reschedule.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;
      return await reschedule.then(
        () => null,
        (error: unknown) => error,
      );
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  }

  it("refuses a reschedule whose old booking another reschedule replaced first", async () => {
    await seedScheduled();

    const error = await rescheduleRacing(async (holder) => {
      await holder`UPDATE public.interview_bookings SET status = 'cancelled' WHERE id = ${ids.oldBooking}`;
      await holder`INSERT INTO public.interview_bookings
        (id, org_id, booking_link_id, application_id, interviewer_id, candidate_name, candidate_email,
          candidate_timezone, starts_at, ends_at, status)
        VALUES (${ids.otherBooking}, ${ids.org}, ${ids.link}, ${ids.application}, ${ids.interviewer}, 'Applicant',
          'applicant@example.com', 'UTC', ${OTHER_SLOT},
          ${new Date(Date.parse(OTHER_SLOT) + HALF_HOUR).toISOString()}, 'confirmed')`;
    });

    // Without the re-read under the lock, both reschedules would leave a confirmed replacement.
    expect(error).toMatchObject({ message: expect.stringContaining("Booking changed during reschedule") });
    const confirmed = (await bookings()).filter((row) => row.status === "confirmed");
    expect(confirmed.map((row) => row.id)).toEqual([ids.otherBooking]);
  });

  it("refuses a reschedule that would undo a cancel committed while it waited", async () => {
    await seedScheduled();

    const error = await rescheduleRacing(async (holder) => {
      await holder`UPDATE public.interview_bookings SET status = 'cancelled' WHERE id = ${ids.oldBooking}`;
      await holder`UPDATE public.applications SET status = 'invite_sent' WHERE id = ${ids.application}`;
    });

    expect(error).toMatchObject({ message: expect.stringContaining("Booking changed during reschedule") });
    expect(await bookings()).toEqual([expect.objectContaining({ id: ids.oldBooking, status: "cancelled" })]);
    const [app] = await sql()<{ status: string }[]>`
      SELECT status FROM public.applications WHERE id = ${ids.application}`;
    expect(app?.status).toBe("invite_sent");
  });

  it("still cancels a booking on an archived event", async () => {
    await seedScheduled();
    await sql()`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

    await expect(cancelBooking(dbAdmin, TOKEN)).resolves.toMatchObject({ applicationStatus: "invite_sent" });
    expect(await bookings()).toEqual([expect.objectContaining({ id: ids.oldBooking, status: "cancelled" })]);
  });
});
