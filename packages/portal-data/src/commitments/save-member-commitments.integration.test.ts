// @vitest-environment node

/**
 * playa-0i3qp.11.50: a member's event commitments are written only by a member who takes part in
 * the event (a confirmed participation that has not answered not_attending) and only while the
 * event is not archived. The participant foreign key alone proves only that a participation row
 * exists, so a pending, declined or not_attending member used to write, and a member with no row
 * got a 23503. The writer takes the org FOR KEY SHARE, the member's profile, the event FOR SHARE,
 * then the participation FOR SHARE (context/knowledge/patterns/event-row-lock-order.md), so an
 * archive in flight makes it wait and then refuses, with no deadlock.
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { NOT_TAKING_PART, saveMemberCommitmentValues } from "./save-member-commitments";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2042;
const ids = {
  org: randomUUID(),
  /** Confirmed, no attendance answer: takes part. */
  member: randomUUID(),
  /** Confirmed, answered not_attending. */
  absent: randomUUID(),
  pending: randomUUID(),
  declined: randomUUID(),
  /** A member of the org with no participation in the event. */
  outsider: randomUUID(),
  event: randomUUID(),
  archivedEvent: randomUUID(),
  eventCommitment: randomUUID(),
  archivedCommitment: randomUUID(),
  annualCommitment: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function rowsFor(profileId: string, eventId: string | null) {
  const rows = await sql()<{ value: unknown; year: number | null }[]>`
    SELECT value, year FROM public.member_commitments
    WHERE org_id = ${ids.org} AND member_id = ${profileId}
      AND event_id IS NOT DISTINCT FROM ${eventId}`;
  return rows;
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

describe.skipIf(!client)("saveMemberCommitmentValues (playa-0i3qp.11.50)", () => {
  beforeAll(async () => {
    const profileIds = [ids.member, ids.absent, ids.pending, ids.declined, ids.outsider];
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Commitments save', ${`commitments-save-${ids.org}`})`;
      for (const id of profileIds) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.archivedEvent}, ${ids.org}, ${`old-${ids.archivedEvent}`}, 'Old burn', 'archived',
          ${`${YEAR - 1}-08-25`}, ${`${YEAR - 1}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
        VALUES
          (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed', NULL),
          (${ids.org}, ${ids.archivedEvent}, ${ids.member}, 'confirmed', NULL),
          (${ids.org}, ${ids.event}, ${ids.absent}, 'confirmed', 'not_attending'),
          (${ids.org}, ${ids.event}, ${ids.pending}, 'pending', NULL),
          (${ids.org}, ${ids.event}, ${ids.declined}, 'declined', NULL)`;
      await tx`INSERT INTO public.commitments (id, org_id, event_id, name, display_name, data_type, min_value, max_value, year)
        VALUES
          (${ids.eventCommitment}, ${ids.org}, ${ids.event}, 'shifts', 'Shifts', 'integer', 0, 10, NULL),
          (${ids.archivedCommitment}, ${ids.org}, ${ids.archivedEvent}, 'shifts', 'Shifts', 'integer', 0, 10, NULL),
          (${ids.annualCommitment}, ${ids.org}, NULL, 'build', 'Build week', 'boolean', NULL, NULL, ${YEAR})`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.events SET status = 'published' WHERE id = ${ids.event}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("writes a confirmed participant's event commitments", async () => {
    await saveMemberCommitmentValues(
      ids.org,
      ids.member,
      { year: YEAR, eventId: ids.event },
      {
        [ids.eventCommitment]: 3,
      },
    );
    expect(await rowsFor(ids.member, ids.event)).toEqual([{ value: 3, year: null }]);
  });

  it("writes the annual path's rows for the scope year, with no participation needed", async () => {
    await saveMemberCommitmentValues(ids.org, ids.outsider, { year: YEAR }, { [ids.annualCommitment]: true });
    expect(await rowsFor(ids.outsider, null)).toEqual([{ value: true, year: YEAR }]);
  });

  it.each([
    ["a not_attending answer", () => ids.absent],
    ["a pending participation", () => ids.pending],
    ["a declined participation", () => ids.declined],
    ["no participation (not the foreign key's 23503)", () => ids.outsider],
  ])("refuses a member with %s and writes nothing", async (_label, profileId) => {
    await expect(
      saveMemberCommitmentValues(
        ids.org,
        profileId(),
        { year: YEAR, eventId: ids.event },
        { [ids.eventCommitment]: 3 },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION", message: NOT_TAKING_PART });
    expect(await rowsFor(profileId(), ids.event)).toEqual([]);
  });

  it("refuses an archived event and writes nothing", async () => {
    await expect(
      saveMemberCommitmentValues(
        ids.org,
        ids.member,
        { year: YEAR - 1, eventId: ids.archivedEvent },
        { [ids.archivedCommitment]: 3 },
      ),
    ).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await rowsFor(ids.member, ids.archivedEvent)).toEqual([]);
  });

  it("waits for an admin archive in flight, then refuses, with no deadlock", async () => {
    // Arrange: the holder archives the event and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

      // Act: the save queues on the event's FOR SHARE behind the archive.
      const save = saveMemberCommitmentValues(
        ids.org,
        ids.member,
        { year: YEAR, eventId: ids.event },
        { [ids.eventCommitment]: 3 },
      );
      save.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the save reads the committed archive. A check before the lock would have written.
      await expect(save).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(await rowsFor(ids.member, ids.event)).toEqual([]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("lets an archive that starts during a save wait for it, with no deadlock", async () => {
    // Arrange: a writer holding the member's profile makes the save park on it (step 2), before
    // it has the event. Then the save takes the event FOR SHARE and the participation.
    const holder = await sql().reserve();
    const archiver = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.member} FOR UPDATE`;

      const save = saveMemberCommitmentValues(
        ids.org,
        ids.member,
        { year: YEAR, eventId: ids.event },
        { [ids.eventCommitment]: 4 },
      );
      save.catch(() => undefined);
      await waitForBlockedBy(pid);
      // The holder takes the event FOR UPDATE. Had the save held the event first, this would
      // wait on it while it waits on us (40P01). With the lattice order, the event is free.
      await holder`SET LOCAL lock_timeout = '1s'`;
      await holder`SELECT id FROM public.events WHERE id = ${ids.event} FOR UPDATE`;
      await holder`COMMIT`;

      // Assert: the save completes, and an archive afterwards sees its row.
      await expect(save).resolves.toBeUndefined();
      await archiver`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;
      expect(await rowsFor(ids.member, ids.event)).toEqual([{ value: 4, year: null }]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
      archiver.release();
    }
  });

  it("makes an archive wait while a save holds the event, until the save commits (#2354 review)", async () => {
    // Arrange: a holder takes the member's participation FOR UPDATE, so the save parks on its
    // participation FOR SHARE (step 5) while it already holds the event FOR SHARE (step 4).
    const holder = await sql().reserve();
    const archiver = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid: holderPid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.member} FOR UPDATE`;

      const save = saveMemberCommitmentValues(
        ids.org,
        ids.member,
        { year: YEAR, eventId: ids.event },
        { [ids.eventCommitment]: 5 },
      );
      save.catch(() => undefined);
      await waitForBlockedBy(holderPid);

      // Act: an archive starts while the save holds the event.
      const [{ pid: archiverPid }] = await archiver<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      let archived = false;
      const archive = archiver`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`.then(() => {
        archived = true;
      });
      archive.catch(() => undefined);

      // Assert: the archive is blocked by the save, not by the holder, and has not run.
      const deadline = Date.now() + 2_000;
      let blockers: number[] = [];
      while (Date.now() < deadline) {
        const [row] = await sql()<{ blockers: number[] }[]>`SELECT pg_blocking_pids(${archiverPid}::int) AS blockers`;
        blockers = row?.blockers ?? [];
        if (blockers.length > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(blockers.length).toBeGreaterThan(0);
      expect(blockers).not.toContain(holderPid);
      expect(archived).toBe(false);

      // Release the save: it writes and commits; only then does the archive go through.
      await holder`COMMIT`;
      await expect(save).resolves.toBeUndefined();
      await archive;
      expect(archived).toBe(true);
      expect(await rowsFor(ids.member, ids.event)).toEqual([{ value: 5, year: null }]);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
      archiver.release();
    }
  });
});
