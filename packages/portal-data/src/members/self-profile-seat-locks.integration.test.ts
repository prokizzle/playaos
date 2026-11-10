// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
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
 * A member's self-profile save that un-ticks this year and names a referrer, racing the referrer's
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

// History edits only touch years up to the current one.
const YEAR = new Date().getUTCFullYear();
const EVENT_TZ = "America/Denver";
const ids = {
  org: randomUUID(),
  event: randomUUID(),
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
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Referral Lock Camp', ${`ref-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        ${tx([ids.member, ids.referrer].map((id) => [id, ids.org, id.slice(0, 8), "member", "active"]))}`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'ref-lock-event', 'Ref Lock Event', 'published', '2099-08-25', '2099-09-02', ${EVENT_TZ}, 'theme_camp')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date) VALUES
        ${tx([ids.member, ids.referrer].map((id) => [ids.org, ids.event, id, "confirmed", "attending", "2099-08-20", "2099-09-10"]))}`;
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
        VALUES (${ids.org}, ${ids.member}, ${YEAR}, 'attending')`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${ids.type}, ${ids.org}, 'Greeter')`;
      await tx`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, start_time, end_time, max_slots, year, event_id, is_published)
        VALUES (${ids.shift}, ${ids.org}, ${ids.type}, '2099-08-30', '09:00', '12:00', 3, 2099, ${ids.event}, true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shift_signups WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shifts WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shift_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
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
      save = updateMemberSelfProfile(ids.org, ids.member, {
        yearsAttended: [],
        profile: { referredByUserId: ids.referrer },
      });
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
