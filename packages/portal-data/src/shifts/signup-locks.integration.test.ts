// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../email/client", () => ({ sendBulkEmails: vi.fn().mockResolvedValue(undefined) }));

/**
 * Lock-order and race tests for shift signups against an isolated local Postgres (playa-0i3qp.5).
 *
 * Global order: organizations → profiles (by id) → lockMemberYear → events → event_participations
 * → shifts (by id) → shift_signups. These run real concurrent transactions on separate connections
 * and assert on committed rows, so a deadlock (40P01) or a lost release fails here.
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
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 6, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { signUpForShift } = await import("./signup");
const { signUpMemberForShift } = await import("./signup-guards");
const { runShiftAdminWorkflow } = await import("./admin-workflow");
const { releaseEventShiftSeats } = await import("./release-event-seats");
const { setMemberEventAttendance } = await import("../members/event-readiness");
const { writeParticipation: writeParticipationFields } = await import("../participation/write");
const { lockShiftRows, promoteShiftWaitlist } = await import("@playa-os/db");

const ids = {
  org: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  type: randomUUID(),
  admin: randomUUID(),
  members: Array.from({ length: 4 }, () => randomUUID()),
};
const EVENT_TZ = "America/Denver";

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function seedShift(options: { maxSlots: number; shiftDate?: string; eventId?: string }): Promise<string> {
  const id = randomUUID();
  await sql()`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, start_time, end_time, max_slots, year, event_id, is_published)
    VALUES (${id}, ${ids.org}, ${ids.type}, ${options.shiftDate ?? "2099-08-30"}, '09:00', '12:00', ${options.maxSlots}, 2099, ${options.eventId ?? ids.event}, true)`;
  return id;
}

async function setParticipation(profileId: string, status: string) {
  await sql()`UPDATE public.event_participations SET status = ${status}
    WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${profileId}`;
}

async function signups(shiftId: string) {
  return sql()<{ user_id: string; waitlisted: boolean }[]>`
    SELECT user_id, waitlisted_at IS NOT NULL AS waitlisted FROM public.shift_signups
    WHERE org_id = ${ids.org} AND shift_id = ${shiftId} AND canceled_at IS NULL ORDER BY user_id`;
}

/**
 * Resolve once another backend is blocked by `blockerPid`: proof the second transaction waits on
 * the writer's lock, not on some unrelated session.
 */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Second transaction never blocked on the writer's lock");
}

/**
 * Participation writers as bead .4 runs them, with their real lock prefixes, then the seam:
 * - `cancel`: the member leaves (profiles FOR UPDATE → events FOR SHARE → participation → cancelled).
 * - `decline`: an organizer decision (organizations FOR UPDATE → profiles FOR UPDATE → participation → declined).
 * - `not_attending`: a member edit (profiles FOR UPDATE → participation → attendance not_attending).
 * `whileLocked(pid)` runs right after the writer's first lock, before it reaches participation, so a
 * signup started there must queue behind it. A signup that took participation or the shift first
 * would deadlock with the writer's later locks.
 */
type ParticipationWrite = "cancel" | "decline" | "not_attending";
async function writeParticipation(
  kind: ParticipationWrite,
  profileId: string,
  whileLocked: (pid: number) => Promise<void> = () => Promise.resolve(),
) {
  if (!db) throw new Error("no database");
  return db.transaction(async (tx) => {
    const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
    if (kind === "decline") {
      await tx.execute(dsql`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`);
      await whileLocked(pid);
    }
    await tx.execute(dsql`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${profileId} FOR UPDATE`);
    if (kind !== "decline") await whileLocked(pid);
    if (kind === "cancel") {
      await tx.execute(dsql`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR SHARE`);
    }
    await tx.execute(
      dsql`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${profileId} FOR NO KEY UPDATE`,
    );
    const change =
      kind === "not_attending"
        ? dsql`attendance_response = 'not_attending'`
        : dsql`status = ${kind === "cancel" ? "cancelled" : "declined"}`;
    await tx.execute(
      dsql`UPDATE public.event_participations SET ${change}
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${profileId}`,
    );
    return releaseEventShiftSeats(tx as unknown as Tx, { orgId: ids.org, eventId: ids.event, profileId });
  });
}

const leaveEvent = (profileId: string, whileLocked?: (pid: number) => Promise<void>) =>
  writeParticipation("cancel", profileId, whileLocked);

describe.skipIf(!enabled)("shift signup lock order against local Postgres (playa-0i3qp.5)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Lock Camp', ${`lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        ${tx([ids.admin, ...ids.members].map((id, i) => [id, ids.org, id.slice(0, 8), i === 0 ? "admin" : "member", "active"]))}`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'lock-event', 'Lock Event', 'published', '2099-08-25', '2099-09-02', ${EVENT_TZ}, 'theme_camp'),
               (${ids.otherEvent}, ${ids.org}, 'lock-event-b', 'Lock Event B', 'published', '2099-08-25', '2099-09-02', ${EVENT_TZ}, 'theme_camp')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, arrival_date, departure_date) VALUES
        ${tx(
          [ids.event, ids.otherEvent].flatMap((eventId) =>
            ids.members.map((id) => [ids.org, eventId, id, "confirmed", "2099-08-20", "2099-09-10"]),
          ),
        )}`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${ids.type}, ${ids.org}, 'Greeter')`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.shifts WHERE org_id = ${ids.org}`;
    for (const id of ids.members) await setParticipation(id, "confirmed");
    await sql()`UPDATE public.event_participations SET attendance_response = NULL WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shift_signups WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shifts WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shift_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("admits exactly one of two concurrent self-signups for the final seat; the other is waitlisted", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [a, b] = ids.members;

    const results = await Promise.all([a, b].map((userId) => signUpForShift({ db, orgId: ids.org, shiftId, userId })));

    expect(results.every((result) => result.ok)).toBe(true);
    const rows = await signups(shiftId);
    expect(rows.filter((row) => !row.waitlisted)).toHaveLength(1);
    expect(rows.filter((row) => row.waitlisted)).toHaveLength(1);
  });

  it("hard-caps the member path: one of two concurrent signups for the final seat is refused as full", async () => {
    const shiftId = await seedShift({ maxSlots: 1 });
    const [a, b] = ids.members;

    const settled = await Promise.allSettled(
      [a, b].map((id) =>
        signUpMemberForShift({
          orgId: ids.org,
          targetProfileId: id,
          actorProfileId: id,
          shiftId,
          eventId: ids.event,
          timeZone: EVENT_TZ,
        }),
      ),
    );

    expect(settled.filter((s) => s.status === "fulfilled")).toHaveLength(1);
    const refused = settled.find((s) => s.status === "rejected");
    expect(refused?.status === "rejected" && String(refused.reason)).toMatch(/full/);
    expect(await signups(shiftId)).toHaveLength(1);
  });

  it("signup vs leave: a signup arriving while the member leaves waits, then is refused, with no deadlock", async () => {
    if (!db) throw new Error("no database");
    const held = await seedShift({ maxSlots: 3 });
    const target = await seedShift({ maxSlots: 3 });
    const [member] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId: held, userId: member })).ok).toBe(true);

    let signup: ReturnType<typeof signUpForShift> | undefined;
    const released = await leaveEvent(member, async (pid) => {
      signup = signUpForShift({ db, orgId: ids.org, shiftId: target, userId: member });
      await waitForBlockedBy(pid);
    });

    expect(await signup).toMatchObject({ ok: false, code: "not_participant" });
    expect(released.releasedSignupIds).toHaveLength(1);
    expect(await signups(held)).toEqual([]);
    expect(await signups(target)).toEqual([]);
  });

  it("leave vs member-path signup: the member path also waits on the participation row", async () => {
    const target = await seedShift({ maxSlots: 3 });
    const [member] = ids.members;

    let signup: Promise<unknown> | undefined;
    await leaveEvent(member, async (pid) => {
      signup = signUpMemberForShift({
        orgId: ids.org,
        targetProfileId: member,
        actorProfileId: member,
        shiftId: target,
        eventId: ids.event,
        timeZone: EVENT_TZ,
      });
      // Swallow until awaited below, so the rejection is not reported as unhandled.
      signup.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    await expect(signup).rejects.toThrow(/participation is required/i);
    expect(await signups(target)).toEqual([]);
  });

  it("admin assign vs leave: a forced assignment waits on the leave and is refused, with no deadlock", async () => {
    const shiftId = await seedShift({ maxSlots: 1 });
    const [member] = ids.members;

    let assign: Promise<unknown> | undefined;
    await leaveEvent(member, async (pid) => {
      assign = runShiftAdminWorkflow(ids.org, ids.admin, {
        action: "assign_member",
        shiftId,
        memberId: member,
        forceAssign: true,
      });
      assign.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    await expect(assign).rejects.toMatchObject({ code: "not_participant" });
    expect(await signups(shiftId)).toEqual([]);
  });

  it("leaving releases future seats only and promotes the waitlist into them", async () => {
    if (!db) throw new Error("no database");
    const future = await seedShift({ maxSlots: 1 });
    const past = await seedShift({ maxSlots: 1, shiftDate: "2000-01-01" });
    const [leaver, waiting] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId: future, userId: leaver })).ok).toBe(true);
    expect(await signUpForShift({ db, orgId: ids.org, shiftId: future, userId: waiting })).toMatchObject({
      ok: true,
      value: { waitlisted: true },
    });
    // A worked past shift: signup refuses past shifts, so the history row is seeded directly.
    await sql()`INSERT INTO public.shift_signups (org_id, shift_id, user_id, status) VALUES (${ids.org}, ${past}, ${leaver}, 'completed')`;

    const released = await leaveEvent(leaver);

    expect(released.releasedSignupIds).toHaveLength(1);
    expect(released.promotedSignupIds).toHaveLength(1);
    expect(await signups(future)).toEqual([{ user_id: waiting, waitlisted: false }]);
    expect(await signups(past)).toEqual([{ user_id: leaver, waitlisted: false }]);
  });

  it("organizer decline vs signup: the signup queues behind the org lock and is refused, with no deadlock", async () => {
    if (!db) throw new Error("no database");
    const held = await seedShift({ maxSlots: 3 });
    const target = await seedShift({ maxSlots: 3 });
    const [member] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId: held, userId: member })).ok).toBe(true);

    let signup: ReturnType<typeof signUpForShift> | undefined;
    const released = await writeParticipation("decline", member, async (pid) => {
      signup = signUpForShift({ db, orgId: ids.org, shiftId: target, userId: member });
      await waitForBlockedBy(pid);
    });

    expect(await signup).toMatchObject({ ok: false, code: "not_participant" });
    expect(released.releasedSignupIds).toHaveLength(1);
    expect(await signups(held)).toEqual([]);
    expect(await signups(target)).toEqual([]);
  });

  it("organizer decline vs another member's signup on the same shift: both commit, no deadlock", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 3 });
    const [declined, other] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId: declined })).ok).toBe(true);

    let signup: ReturnType<typeof signUpForShift> | undefined;
    await writeParticipation("decline", declined, async (pid) => {
      signup = signUpForShift({ db, orgId: ids.org, shiftId, userId: other });
      await waitForBlockedBy(pid);
    });

    expect(await signup).toMatchObject({ ok: true });
    expect(await signups(shiftId)).toEqual([{ user_id: other, waitlisted: false }]);
  });

  it("member not_attending edit vs signup: queues behind the profile lock, releases the seat, refuses the signup", async () => {
    if (!db) throw new Error("no database");
    const held = await seedShift({ maxSlots: 3 });
    const target = await seedShift({ maxSlots: 3 });
    const [member] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId: held, userId: member })).ok).toBe(true);

    let signup: ReturnType<typeof signUpForShift> | undefined;
    const released = await writeParticipation("not_attending", member, async (pid) => {
      signup = signUpForShift({ db, orgId: ids.org, shiftId: target, userId: member });
      await waitForBlockedBy(pid);
    });

    expect(await signup).toMatchObject({ ok: false, code: "not_participant" });
    expect(released.releasedSignupIds).toHaveLength(1);
    expect(await signups(held)).toEqual([]);
  });

  it("admin assign vs organizer decline: the forced assignment waits and is refused, with no deadlock", async () => {
    const shiftId = await seedShift({ maxSlots: 1 });
    const [member] = ids.members;

    let assign: Promise<unknown> | undefined;
    await writeParticipation("decline", member, async (pid) => {
      assign = runShiftAdminWorkflow(ids.org, ids.admin, {
        action: "assign_member",
        shiftId,
        memberId: member,
        forceAssign: true,
      });
      assign.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    await expect(assign).rejects.toMatchObject({ code: "not_participant" });
    expect(await signups(shiftId)).toEqual([]);
  });

  it("promotion passes over a queued member who no longer participates and leaves their row queued", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [leaver, stale, eligible] = ids.members;
    for (const userId of [leaver, stale, eligible]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId })).ok).toBe(true);
    }
    // `stale` stopped participating without passing through the seam (e.g. an imported row).
    await setParticipation(stale, "declined");

    const released = await leaveEvent(leaver);

    expect(released.promotedSignupIds).toHaveLength(1);
    expect(await signups(shiftId)).toEqual(
      [
        { user_id: stale, waitlisted: true },
        { user_id: eligible, waitlisted: false },
      ].sort((a, b) => a.user_id.localeCompare(b.user_id)),
    );
  });

  it("the seam is a no-op while the participation is still active", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 3 });
    const [member] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId: member })).ok).toBe(true);

    const released = await db.transaction((tx) =>
      releaseEventShiftSeats(tx as unknown as Tx, { orgId: ids.org, eventId: ids.event, profileId: member }),
    );

    expect(released).toEqual({ releasedSignupIds: [], promotedSignupIds: [] });
    expect(await signups(shiftId)).toEqual([{ user_id: member, waitlisted: false }]);
  });

  it("cancel restores capacity: after a release the freed seat can be taken again", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [leaver, next] = ids.members;
    expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId: leaver })).ok).toBe(true);

    await leaveEvent(leaver);

    expect(await signUpForShift({ db, orgId: ids.org, shiftId, userId: next })).toMatchObject({
      ok: true,
      value: { waitlisted: false },
    });
  });

  it("a member answering not attending loses this event's seats and keeps another event's", async () => {
    if (!db) throw new Error("no database");
    const here = await seedShift({ maxSlots: 3 });
    const elsewhere = await seedShift({ maxSlots: 3, eventId: ids.otherEvent });
    const [member] = ids.members;
    for (const shiftId of [here, elsewhere]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId: member })).ok).toBe(true);
    }

    await setMemberEventAttendance({
      orgId: ids.org,
      eventId: ids.event,
      profileId: member,
      attendanceResponse: "not_attending",
    });

    expect(await signups(here)).toEqual([]);
    expect(await signups(elsewhere)).toEqual([{ user_id: member, waitlisted: false }]);
  });

  it("the shared participation writer releases a not-attending member's seat to the next in line", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [member, next] = ids.members;
    for (const userId of [member, next]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId })).ok).toBe(true);
    }

    await db.transaction((tx) =>
      writeParticipationFields(
        tx as unknown as Tx,
        { orgId: ids.org, profileId: member, scope: { eventId: ids.event } },
        { attendanceResponse: "not_attending" },
        { create: false },
      ),
    );

    expect(await signups(shiftId)).toEqual([{ user_id: next, waitlisted: false }]);
  });

  it("promotion passes over a queued member whose answer is not attending", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [leaver, away, eligible] = ids.members;
    for (const userId of [leaver, away, eligible]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId })).ok).toBe(true);
    }
    // Written without the seam, so `away` is still queued when the seat frees up.
    await sql()`UPDATE public.event_participations SET attendance_response = 'not_attending'
      WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${away}`;

    await leaveEvent(leaver);

    expect(await signups(shiftId)).toEqual(
      [
        { user_id: away, waitlisted: true },
        { user_id: eligible, waitlisted: false },
      ].sort((a, b) => a.user_id.localeCompare(b.user_id)),
    );
  });

  it("a promotion that seats a member who is answering not attending is undone by their release", async () => {
    if (!db) throw new Error("no database");
    const shiftId = await seedShift({ maxSlots: 1 });
    const [seated, member, next] = ids.members;
    for (const userId of [seated, member, next]) {
      expect((await signUpForShift({ db, orgId: ids.org, shiftId, userId })).ok).toBe(true);
    }

    // Promotion holds the shift and seats `member`, whose participation it reads without a lock.
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    let promotionPid: number | undefined;
    const promotion = db.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      promotionPid = pid;
      await lockShiftRows(tx as unknown as Tx, ids.org, [shiftId]);
      await tx.execute(
        dsql`DELETE FROM public.shift_signups WHERE org_id = ${ids.org} AND shift_id = ${shiftId} AND user_id = ${seated}`,
      );
      const promoted = await promoteShiftWaitlist(tx as unknown as Tx, ids.org, shiftId, { timeZone: EVENT_TZ });
      started.resolve();
      await gate.promise;
      return promoted;
    });
    await started.promise;

    const answer = setMemberEventAttendance({
      orgId: ids.org,
      eventId: ids.event,
      profileId: member,
      attendanceResponse: "not_attending",
    });
    await waitForBlockedBy(promotionPid as number);
    gate.resolve();

    expect(await promotion).toHaveLength(1);
    await answer;
    const rows = await signups(shiftId);
    expect(rows).toEqual([{ user_id: next, waitlisted: false }]);
    expect(rows.filter((row) => !row.waitlisted)).toHaveLength(1);
  });
});
