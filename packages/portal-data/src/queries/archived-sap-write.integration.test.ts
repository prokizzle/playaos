// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

/**
 * SAP writes against an archive, on an isolated local Postgres (playa-0i3qp.11.2.40, ADR-132:
 * archived events are read-only).
 *
 * The REST routes and portal actions resolve the event in write mode before calling these writers,
 * but that is only a pre-check: an archive could commit between it and the write. Each writer now
 * holds the event FOR SHARE inside its own transaction, so a write started during an archive waits
 * for it and is then refused. The assignment create also locks the member's profile before the
 * event, so it never deadlocks with that member's registration
 * (context/knowledge/patterns/event-row-lock-order.md).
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
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

const { createSapAssignment, deleteSapAssignment, updateSapAllocation } = await import("./sap");

const YEAR = 2099;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  member: randomUUID(),
  /** Holds an assignment the delete case removes. */
  holder: randomUUID(),
  assignment: randomUUID(),
};
const scope = { year: YEAR, eventId: ids.event };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`. Under vitest's 5s, so a RED fails here. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No backend became blocked by ${blockerPid} within ${timeoutMs}ms`);
}

/** Start `start` while an archive of the event is uncommitted, then commit the archive. */
async function duringArchive(start: () => Promise<unknown>) {
  let work: Promise<unknown> | undefined;
  await sql().begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    work = start();
    work.catch(() => undefined);
    await waitForBlockedBy(pid);
  });
  // Wrapped, so the caller's await does not unwrap the writer's promise.
  return { work: work as Promise<unknown> };
}

/**
 * Hold the member's profile FOR UPDATE, as a registration does, start `start`, then take the event
 * FOR UPDATE, the registration's next lock. A writer that held the event before the profile would
 * now deadlock with it (40P01).
 */
async function holdProfileThenEvent(profileId: string, start: () => Promise<unknown>) {
  let work: Promise<unknown> | undefined;
  await sql().begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`SET LOCAL lock_timeout = '3s'`;
    await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
    await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${profileId} FOR UPDATE`;
    work = start();
    work.catch(() => undefined);
    await waitForBlockedBy(pid);
    await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
  });
  return { work: work as Promise<unknown> };
}

async function assignmentCount(userId: string): Promise<number> {
  const [row] = await sql()<{ count: number }[]>`
    SELECT count(*)::int AS count FROM public.sap_assignments WHERE org_id = ${ids.org} AND user_id = ${userId}`;
  return row?.count ?? 0;
}

describe.skipIf(!enabled)("SAP writes against an archive (playa-0i3qp.11.2.40)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'SAP Archive Camp', ${`sap-archive-${ids.org}`}, 'theme_camp')`;
      for (const id of [ids.member, ids.holder]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'sap-archive', 'SAP Archive', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
      for (const id of [ids.member, ids.holder]) {
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
          VALUES (${ids.org}, ${ids.event}, ${id}, 'confirmed', 'attending')`;
      }
    });
  });

  beforeEach(async () => {
    await sql()`UPDATE public.events SET status = 'published', archived_at = NULL WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    await sql()`DELETE FROM public.sap_assignments WHERE org_id = ${ids.org}`;
    await sql()`DELETE FROM public.sap_allocations WHERE org_id = ${ids.org}`;
    await sql()`INSERT INTO public.sap_assignments (id, org_id, event_id, user_id)
      VALUES (${ids.assignment}, ${ids.org}, ${ids.event}, ${ids.holder})`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.sap_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.sap_allocations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("makes an assignment create started during an archive wait, then refuses it", async () => {
    const create = await duringArchive(() => createSapAssignment(ids.org, { ...scope, userId: ids.member }));

    await expect(create.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await assignmentCount(ids.member)).toBe(0);
  });

  it("locks the member's profile before the event, so the member's registration does not deadlock it", async () => {
    const create = await holdProfileThenEvent(ids.member, () =>
      createSapAssignment(ids.org, { ...scope, userId: ids.member }),
    );

    await expect(create.work).resolves.toMatchObject({ userId: ids.member, eventId: ids.event });
  });

  it("finds a member sent as an uppercase id and creates the assignment", async () => {
    const row = await createSapAssignment(ids.org, { ...scope, userId: ids.member.toUpperCase() });

    expect(row).toMatchObject({ userId: ids.member, eventId: ids.event });
    expect(await assignmentCount(ids.member)).toBe(1);
  });

  it("makes an allocation write started during an archive wait, then refuses it", async () => {
    const update = await duringArchive(() => updateSapAllocation(ids.org, { ...scope, totalAllocated: 12 }));

    await expect(update.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    const [row] = await sql()<{ count: number }[]>`
      SELECT count(*)::int AS count FROM public.sap_allocations WHERE org_id = ${ids.org}`;
    expect(row?.count).toBe(0);
  });

  it("makes an assignment delete started during an archive wait, then refuses it", async () => {
    const remove = await duringArchive(() => deleteSapAssignment(ids.org, ids.assignment, { eventId: ids.event }));

    await expect(remove.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await assignmentCount(ids.holder)).toBe(1);
  });
});
