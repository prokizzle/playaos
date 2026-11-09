// @vitest-environment node

import * as schema from "@playa-os/db/schema";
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

/**
 * Profile-first lock order of the admin application writers, on an isolated local Postgres
 * (playa-0i3qp.11.2.33 PR3a, option (b); context/knowledge/patterns/event-row-lock-order.md).
 *
 * The member application routes and a profile delete hold the applicant's profile and then reach
 * the application row (applications_user_id_fkey). Every writer that locks a profile therefore takes
 * it before the application, including promote-to-active, the interview booking and the public
 * cancellation, which took the application first until the PR3a review:
 * - R-profile-first: a holder takes the applicant profile, a transition queues behind it, then the
 *   holder takes the application row. A transition that locked the application first closes the
 *   cycle (40P01).
 * - R-workflow: a workflow phase (referrer update) and a transition on the same application. A
 *   phase that took the application before its profiles held it while the transition, holding the
 *   profiles, waited for it.
 * - R-delete-referrer: an admin delete of profile B, who referred applicant A (A < B), and a
 *   transition of A's application with B as the actor. The delete's ON DELETE SET NULL reaches A
 *   late; a delete that locked only B held it while the transition, holding A, waited for B (40P01).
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
const db = client ? drizzle(client, { schema }) : null;

const { transitionApplicationForOrg } = await import("./transition");
const { runApplicationWorkflow } = await import("./workflow");
const { deleteOrgProfile } = await import("../members/delete-profile");

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  applicant: randomUUID(),
  application: randomUUID(),
};

/** True when `value`, or any error or cause inside it, is a Postgres deadlock (40P01). */
function isDeadlock(value: unknown, seen = new Set<unknown>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  const record = value as Record<string, unknown>;
  if (record.code === "40P01" || /deadlock detected/.test(String(record.message ?? ""))) return true;
  return Object.getOwnPropertyNames(value).some((key) => isDeadlock(record[key], seen));
}

/** Two fresh profile ids, A < B in Postgres uuid order (lowercase text order). */
function orderedPair(): [string, string] {
  const [a, b] = [randomUUID(), randomUUID()].sort();
  return [a as string, b as string];
}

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

/** Resolve once some backend waits on a lock, directly or behind another waiter. */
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

function waitlist() {
  if (!db) throw new Error("no database");
  return transitionApplicationForOrg({
    db,
    orgId: ids.org,
    applicationId: ids.application,
    to: "waitlisted",
    actorProfileId: ids.admin,
  });
}

async function application() {
  const [row] = await sql()<{ status: string | null; referred_by_user_id: string | null }[]>`
    SELECT status, referred_by_user_id FROM public.applications WHERE id = ${ids.application}`;
  return row;
}

describe.skipIf(!enabled)("admin application writers lock profiles first (playa-0i3qp.11.2.33)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Profile Lock Camp', ${`profile-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 8)}, 'admin', 'active'),
        (${ids.applicant}, ${ids.org}, ${ids.applicant.slice(0, 8)}, 'applicant', 'interviewed')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'profile-lock', 'Profile Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles)
        VALUES (${ids.application}, ${ids.org}, ${ids.applicant}, ${YEAR}, ${ids.event}, 'interviewed', true)`;
      await tx`INSERT INTO public.interviewers (user_id, org_id, is_active) VALUES (${ids.admin}, ${ids.org}, true)`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.applications SET status = 'interviewed', decision = NULL, referred_by_user_id = NULL,
        decision_made_by_user_id = NULL, decision_made_at = NULL WHERE id = ${ids.application}`;
      await tx`UPDATE public.profiles SET status = 'interviewed', referred_by_user_id = NULL WHERE id = ${ids.applicant}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.interviewers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("R-profile-first: a transition waits on the applicant's profile, not the application, so a profile-then-application writer is never deadlocked", async () => {
    // Arrange: the holder plays the member application PATCH (profile FOR UPDATE, then the application).
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      await holder`SET LOCAL lock_timeout = '3s'`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.applicant} FOR NO KEY UPDATE`;

      // Act: the transition queues behind the holder's profile lock.
      const result = waitlist();
      result.catch(() => undefined);
      await waitForBlockedBy(pid);

      // The holder's next lock. A transition holding the application here closes the cycle.
      await holder`SELECT id FROM public.applications WHERE id = ${ids.application} FOR NO KEY UPDATE`;
      await holder`COMMIT`;

      // Assert
      expect(await result).toMatchObject({ ok: true, value: { status: "waitlisted" } });
      expect((await application())?.status).toBe("waitlisted");
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("R-workflow: a workflow phase and a transition on the same application both complete", async () => {
    // Arrange: a holder keeps the admin's profile, which the transition (actor) and the referrer
    // update (new referrer key) both lock.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.admin} FOR NO KEY UPDATE`;

      // Act: the transition queues first, then the workflow phase.
      const transition = waitlist();
      transition.catch(() => undefined);
      await waitForBlockedBy(pid);
      const workflow = runApplicationWorkflow({
        orgId: ids.org,
        applicationId: ids.application,
        actorProfileId: ids.admin,
        operation: { action: "referrer", referrerUserId: ids.admin },
      });
      workflow.catch(() => undefined);
      await waitForLockWaiters(2);

      // Release: the transition takes the profiles, then the application. A phase that held the
      // application while it waited for the profiles deadlocks here (40P01).
      await holder`COMMIT`;

      // Assert
      expect(await transition).toMatchObject({ ok: true, value: { status: "waitlisted" } });
      await expect(workflow).resolves.toBeDefined();
      expect(await application()).toEqual({ status: "waitlisted", referred_by_user_id: ids.admin });
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("R-delete-referrer: deleting a referrer while a transition holds its referee completes without 40P01", async () => {
    if (!db) throw new Error("no database");
    // Arrange: B (admin, the actor) referred A; each has an application.
    const [a, b] = orderedPair();
    const [appA, appB] = [randomUUID(), randomUUID()];
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${b}, ${ids.org}, ${b.slice(0, 8)}, 'admin', 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, referred_by_user_id) VALUES
        (${a}, ${ids.org}, ${a.slice(0, 8)}, 'applicant', 'interviewed', ${b})`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles) VALUES
        (${appA}, ${ids.org}, ${a}, ${YEAR}, ${ids.event}, 'interviewed', true),
        (${appB}, ${ids.org}, ${b}, ${YEAR}, ${ids.event}, 'interviewed', true)`;
    });
    const holder = await sql().reserve();
    try {
      // The holder keeps B's application, so the delete stalls after its profile locks.
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.applications WHERE id = ${appB} FOR UPDATE`;

      // Act: the delete queues on B's application; the transition (A, then B) queues behind it.
      const removal = deleteOrgProfile(db, ids.org, b).then(
        () => null,
        (error: unknown) => error,
      );
      await waitForBlockedBy(pid);
      const transition = transitionApplicationForOrg({
        db,
        orgId: ids.org,
        applicationId: appA,
        to: "waitlisted",
        actorProfileId: b,
      }).catch((error: unknown) => error);
      await waitForLockWaiters(2);
      await holder`COMMIT`;

      // Assert: the delete finishes and nulls A's referrer. A delete that locked only B deadlocks here.
      const [removalError, outcome] = await Promise.all([removal, transition]);
      const { logError } = await import("@playa-os/portal-infra/errors/logger");
      const deadlocks = [removalError, outcome, ...vi.mocked(logError).mock.calls.flat()].filter((value) =>
        isDeadlock(value),
      );
      expect(deadlocks).toEqual([]);
      expect(removalError).toBeNull();
      const [referee] = await sql()<{ referred_by_user_id: string | null }[]>`
        SELECT referred_by_user_id FROM public.profiles WHERE id = ${a}`;
      expect(referee?.referred_by_user_id).toBeNull();
      const [gone] = await sql()<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM public.profiles WHERE id = ${b}`;
      expect(gone?.count).toBe(0);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("records what get_next_interviewer() returns without JWT claims (playa-0i3qp.11.2.41)", async () => {
    // Report only: dbAdmin sets no org claim, and the function filters on current_org_id(). The
    // result goes to playa-0i3qp.11.2.41; this case does not assert a fix.
    const [row] = await sql()<{ interviewer_id: string | null }[]>`
      SELECT get_next_interviewer() AS interviewer_id`;
    process.stdout.write(`[11.2.41] get_next_interviewer() without claims: ${row?.interviewer_id ?? "null"}\n`);
    expect(row).toBeDefined();
  });
});
