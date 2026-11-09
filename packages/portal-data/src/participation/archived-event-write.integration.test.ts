// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as schema from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../email/client", () => ({ sendBulkEmails: vi.fn().mockResolvedValue(undefined) }));

/**
 * Archive races for event-scope participation writes against an isolated local Postgres
 * (playa-0i3qp.11.2.33, ADR-132: archived events are read-only).
 *
 * `writeParticipation` holds the event FOR SHARE from its archived check to commit. Archiving takes
 * the event row FOR UPDATE, so the two serialize on that one row: an archive waits for a write in
 * flight, and a write started during an archive waits and then sees `archived`. A check run before
 * the transaction would pass both writes.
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
const db = client ? drizzle(client, { schema }) : null;

const { writeParticipation } = await import("./write");
const { registerForEvent } = await import("../members/event-registration");
const { createDocumentChecked } = await import("../documents/create-checked");

const ids = { org: randomUUID(), event: randomUUID(), member: randomUUID() };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Second transaction never blocked on the first one's lock");
}

/** The member's attendance on the event, as committed. */
async function attendance(): Promise<string | null> {
  const [row] = await sql()<{ attendance_response: string | null }[]>`
    SELECT attendance_response FROM public.event_participations
    WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.member}`;
  return row?.attendance_response ?? null;
}

async function eventStatus(): Promise<string | undefined> {
  const [row] = await sql()<{ status: string }[]>`
    SELECT status FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event}`;
  return row?.status;
}

/** One event-scope write in its own transaction; `beforeCommit` runs after the write, still holding its locks. */
function writeAttending(beforeCommit: (pid: number) => Promise<void> = () => Promise.resolve()) {
  if (!db) throw new Error("no database");
  return db.transaction(async (tx) => {
    const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
    await writeParticipation(
      tx as unknown as Tx,
      { orgId: ids.org, profileId: ids.member, scope: { eventId: ids.event } },
      { attendanceResponse: "attending" },
      { create: false },
    );
    await beforeCommit(pid);
  });
}

describe.skipIf(!enabled)("event-scope participation writes against an archive (playa-0i3qp.11.2.33)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Archive Camp', ${`archive-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 8)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'archive-event', 'Archive Event', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed')`;
    });
  });

  beforeEach(async () => {
    await sql()`UPDATE public.events SET status = 'published' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    await sql()`UPDATE public.event_participations SET attendance_response = NULL WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("makes an archive wait for a write in flight, so the write commits on a writable event", async () => {
    let archive: Promise<unknown> | undefined;
    await writeAttending(async (pid) => {
      // A postgres.js query is lazy: `.then` sends it now, on another connection.
      archive =
        sql()`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`.then(
          (rows) => rows,
        );
      await waitForBlockedBy(pid);
    });
    await archive;

    expect(await attendance()).toBe("attending");
    expect(await eventStatus()).toBe("archived");
  });

  it("makes a write started during an archive wait, then refuses it as read-only", async () => {
    let write: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      write = writeAttending();
      // Observe the rejection now, so it is not unhandled while the archive commits.
      write.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    await expect(write).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(await attendance()).toBeNull();
  });

  it("refuses a write to an already archived event and leaves the participation unchanged", async () => {
    await sql()`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;

    await expect(writeAttending()).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(await attendance()).toBeNull();
  });

  /**
   * Registration locks the profile FOR UPDATE, then the event (lockRegistration). The write must take
   * them in the same order. With the event first, a write holding the event FOR SHARE and waiting for
   * the profile, and a registration holding the profile and waiting for the event FOR UPDATE,
   * deadlock and Postgres aborts one of them (40P01).
   */
  it("takes the profile before the event, so a registration holding the profile is never deadlocked", async () => {
    let write: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      // Fail fast instead of hanging if the lock order regresses.
      await tx`SET LOCAL lock_timeout = '3s'`;
      // Registration's first locks: the org KEY SHARE, then the member's profile FOR UPDATE.
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member} FOR UPDATE`;
      write = writeAttending();
      write.catch(() => undefined);
      await waitForBlockedBy(pid);
      // Registration's next lock. The write is queued on the profile and holds no event lock yet,
      // so this is granted at once; with the event taken first it would deadlock.
      await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
    });

    await expect(write).resolves.toBeUndefined();
    expect(await attendance()).toBe("attending");
  });

  it("runs real registrations alongside writes without a deadlock (5 rounds)", async () => {
    for (let round = 0; round < 5; round++) {
      const [registered, written] = await Promise.allSettled([
        registerForEvent({ orgId: ids.org, profileId: ids.member, eventId: ids.event }),
        writeAttending(),
      ]);
      expect(registered, `round ${round}`).toMatchObject({ status: "fulfilled" });
      expect(written, `round ${round}`).toMatchObject({ status: "fulfilled" });
    }
    expect(await attendance()).toBe("attending");
  });

  /**
   * playa-0i3qp.11.2.43: the REST and MCP document create takes the event FOR SHARE inside its insert's
   * transaction. Started during an archive, it waits for the archive, then reads `archived` and
   * inserts nothing. The write-mode scope resolve before it is a fast-fail only.
   */
  it("makes a document create started during an archive wait, then refuses it and inserts nothing", async () => {
    let create: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      create = createDocumentChecked({
        orgId: ids.org,
        name: "Archive race waiver",
        documentType: "waiver",
        year: 2099,
        eventId: ids.event,
      });
      // Observe the rejection now, so it is not unhandled while the archive commits.
      create.catch(() => undefined);
      // Under Vitest's 5s test timeout, so a create that never waits fails with the helper's message.
      await waitForBlockedBy(pid, 3_000);
    });

    await expect(create).rejects.toBeInstanceOf(EventReadOnlyError);
    const [row] = await sql()<{ count: number }[]>`
      SELECT count(*)::int AS count FROM public.documents WHERE org_id = ${ids.org}`;
    expect(row?.count).toBe(0);
  });
});
