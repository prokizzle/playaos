// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../email/client", () => ({ sendBulkEmails: vi.fn().mockResolvedValue(undefined) }));

/**
 * A member's self-profile save that answers "not attending" for this year and names a referrer, racing the referrer's
 * own participation write, against an isolated local Postgres (playa-0i3qp.5, Copilot #4498131859).
 *
 * The referrer's writer holds their profile FOR UPDATE and then locks the shared shift to release
 * seats. The save's referrer foreign key takes KEY SHARE on that profile. If the save locked the
 * shift first (releasing its own seat) and only then wrote the profile, each would wait on the
 * other and Postgres would abort one with 40P01. The save must write the profile before any shift
 * lock, so it queues behind the referrer and both commit.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_SHIFT_SIGNUP_LOCK_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_SHIFT_SIGNUP_LOCK_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { updateMemberSelfProfile } = await import("./self-profile");
const { signUpForShift } = await import("../shifts/signup");
const { releaseEventShiftSeats } = await import("../shifts/release-event-seats");
const { updateMemberOnboarding } = await import("./onboarding-update");

// History edits only touch years up to the current one.
const YEAR = new Date().getUTCFullYear();
const EVENT_TZ = "America/Denver";
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  /** An undated draft with no participations: it owns no year. */
  otherEvent: randomUUID(),
  type: randomUUID(),
  shift: randomUUID(),
  member: randomUUID(),
  referrer: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("The save never blocked on the referrer's profile lock");
}

describe.skipIf(!enabled)("self-profile save vs a referrer's participation write (playa-0i3qp.5)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Referral Lock Camp', ${`ref-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        ${tx([ids.member, ids.referrer].map((id) => [id, ids.org, id.slice(0, 8), "member", "active"]))}`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'ref-lock-event', 'Ref Lock Event', 'published', '2099-08-25', '2099-09-02', ${EVENT_TZ}, 'theme_camp')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status)
        VALUES (${ids.otherEvent}, ${ids.org}, 'ref-lock-other', 'Other Event', 'draft')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date) VALUES
        ${tx([ids.member, ids.referrer].map((id) => [ids.org, ids.event, id, "confirmed", "attending", "2099-08-20", "2099-09-10"]))}`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
        VALUES (${ids.org}, ${ids.member}, ${YEAR}, 'attending')`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${ids.type}, ${ids.org}, 'Greeter')`;
      await tx`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, start_time, end_time, max_slots, year, event_id, is_published)
        VALUES (${ids.shift}, ${ids.org}, ${ids.type}, '2099-08-30', '09:00', '12:00', 3, 2099, ${ids.event}, true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shift_signups WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shifts WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shift_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profile_edit_logs WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.profiles SET referred_by_user_id = NULL WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  // ADR-132 / playa-0i3qp.11.5.4: attendance history is annual-only, and YEAR is event-owned (the
  // main event's legacy provenance), so history never writes it: the event participation is the answer.
  const readParticipation = () => sql()<{ attendance_response: string | null; fields_updated_at: string }[]>`
    SELECT attendance_response, fields_updated_at::text FROM public.event_participations
    WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.member}`;
  const readAnnual = () => sql()<{ attendance_response: string | null; updated_at: string }[]>`
    SELECT attendance_response, updated_at::text FROM public.member_camp_years
    WHERE org_id = ${ids.org} AND user_id = ${ids.member} AND year = ${YEAR}`;
  const activeSignups = () => sql()<{ user_id: string }[]>`
    SELECT user_id FROM public.shift_signups
    WHERE org_id = ${ids.org} AND user_id = ${ids.member} AND canceled_at IS NULL`;
  /** Sign the member up, run `saves`, then drop the signup so later cases start clean. */
  async function withMemberSeat(saves: () => Promise<void>) {
    if (!db) throw new Error("no database");
    expect((await signUpForShift({ db, orgId: ids.org, shiftId: ids.shift, userId: ids.member })).ok).toBe(true);
    try {
      await saves();
      expect(await activeSignups()).toEqual([{ user_id: ids.member }]);
    } finally {
      await sql()`DELETE FROM public.shift_signups WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    }
  }

  it("un-ticking an event-owned year writes nothing to member_camp_years and leaves the participation", async () => {
    const [annualBefore] = await readAnnual();
    const [before] = await readParticipation();
    expect((await updateMemberSelfProfile(ids.org, ids.member, { yearsAttended: [] }, YEAR)).ok).toBe(true);
    expect(await readAnnual()).toEqual([annualBefore]);
    expect(await readParticipation()).toEqual([before]);
    expect(before?.attendance_response).toBe("attending");
  });

  it("a history un-tick saved with travel keeps the main event attending and its seat (Copilot 4532072557)", async () => {
    await withMemberSeat(async () => {
      const result = await updateMemberSelfProfile(
        ids.org,
        ids.member,
        {
          year: YEAR,
          yearsAttended: [],
          campYear: { transportMode: "burner_bus" },
        },
        YEAR,
      );
      expect(result.ok).toBe(true);
      expect((await readParticipation())[0]?.attendance_response).toBe("attending");
      expect((await readAnnual())[0]?.attendance_response).toBe("attending");
    });
  });

  it("a history un-tick then a transport-only save keeps the main event attending and its seat", async () => {
    await withMemberSeat(async () => {
      expect((await updateMemberSelfProfile(ids.org, ids.member, { yearsAttended: [] }, YEAR)).ok).toBe(true);
      const travel = await updateMemberSelfProfile(
        ids.org,
        ids.member,
        {
          year: YEAR,
          campYear: { transportMode: "rv" },
        },
        YEAR,
      );
      expect(travel.ok).toBe(true);
      expect((await readParticipation())[0]?.attendance_response).toBe("attending");
    });
  });

  it("an onboarding save for an event the member is not in saves neither profile nor participation (Copilot 4532072503)", async () => {
    const result = await updateMemberOnboarding({
      orgId: ids.org,
      profileId: ids.member,
      year: YEAR,
      eventId: ids.otherEvent,
      payload: { firstName: "Refused", attendanceResponse: "not_attending" },
    });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
    const [profile] = await sql()<{ first_name: string | null }[]>`
      SELECT first_name FROM public.profiles WHERE id = ${ids.member}`;
    expect(profile?.first_name).not.toBe("Refused");
    const participations = await sql()<{ event_id: string }[]>`
      SELECT event_id FROM public.event_participations WHERE org_id = ${ids.org} AND profile_id = ${ids.member}`;
    expect(participations).toEqual([{ event_id: ids.event }]);
    expect((await readParticipation())[0]?.attendance_response).toBe("attending");
  });

  it("queues behind the referrer's profile lock before taking any shift lock; both commit", async () => {
    if (!db) throw new Error("no database");
    for (const userId of [ids.member, ids.referrer]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId: ids.shift, userId })).ok).toBe(true);
    }

    let save: ReturnType<typeof updateMemberSelfProfile> | undefined;
    // The referrer answers "not attending" through a writer with the shared lock prefix: profile
    // FOR UPDATE, participation FOR NO KEY UPDATE, then the seat release, which locks the shift.
    const referrerRelease = await db.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      await tx.execute(
        dsql`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.referrer} FOR UPDATE`,
      );
      save = updateMemberSelfProfile(
        ids.org,
        ids.member,
        {
          year: YEAR,
          campYear: { attendanceResponse: "not_attending" },
          profile: { referredByUserId: ids.referrer },
        },
        YEAR,
      );
      // Swallow until awaited below, so a rejection is not reported as unhandled.
      save.catch(() => undefined);
      await waitForBlockedBy(pid);
      await tx.execute(
        dsql`SELECT id FROM public.event_participations
          WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.referrer} FOR NO KEY UPDATE`,
      );
      await tx.execute(
        dsql`UPDATE public.event_participations SET attendance_response = 'not_attending'
          WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.referrer}`,
      );
      return releaseEventShiftSeats(tx as unknown as Tx, {
        orgId: ids.org,
        eventId: ids.event,
        profileId: ids.referrer,
      });
    });

    expect(referrerRelease.releasedSignupIds).toHaveLength(1);
    expect(await save).toMatchObject({ ok: true });
    const [profile] = await sql()<{ referred_by_user_id: string | null }[]>`
      SELECT referred_by_user_id FROM public.profiles WHERE id = ${ids.member}`;
    expect(profile?.referred_by_user_id).toBe(ids.referrer);
    const [participation] = await sql()<{ attendance_response: string | null }[]>`
      SELECT attendance_response FROM public.event_participations
      WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.member}`;
    expect(participation?.attendance_response).toBe("not_attending");
    const remaining = await sql()<{ user_id: string }[]>`
      SELECT user_id FROM public.shift_signups WHERE org_id = ${ids.org} AND canceled_at IS NULL`;
    expect(remaining).toEqual([]);
  });
});
