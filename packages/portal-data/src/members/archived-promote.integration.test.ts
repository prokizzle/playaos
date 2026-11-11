// @vitest-environment node

/**
 * playa-0i3qp.11.2.39 (PR3b-B): promote-to-active refuses a batch that reaches an archived event
 * (ADR-132). The check reads the batch's events FOR SHARE inside the transaction, after the org,
 * profile and application locks, so a promote that starts while an archive is in flight waits for
 * it and is refused. One archived event refuses the whole batch, and nothing is written.
 */

import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const { promoteToActive } = await import("./accounts-promote-to-active");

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

const YEAR = 2039;
const ids = {
  org: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  memberA: randomUUID(),
  memberB: randomUUID(),
};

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

/** Nothing was promoted: both profiles still registered, both applications still pending. */
async function expectNothingWritten() {
  const profiles = await sql()<{ status: string }[]>`
    SELECT status FROM public.profiles WHERE org_id = ${ids.org}`;
  expect(profiles.map((row) => row.status)).toEqual(["registered", "registered"]);
  const apps = await sql()<{ status: string }[]>`
    SELECT status FROM public.applications WHERE org_id = ${ids.org}`;
  expect(apps.map((row) => row.status)).toEqual(["pending", "pending"]);
  const years = await sql()`SELECT 1 FROM public.member_camp_years WHERE org_id = ${ids.org}`;
  expect(years).toHaveLength(0);
}

describe.skipIf(!client)("promote-to-active on an archived event (playa-0i3qp.11.2.39)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Archived promote', ${`archived-promote-${ids.org}`})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      for (const [event, slug] of [
        [ids.eventA, "burn-a"],
        [ids.eventB, "burn-b"],
      ] as const) {
        await tx`INSERT INTO public.events
          (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
          VALUES (${event}, ${ids.org}, ${`${slug}-${event}`}, ${slug}, 'published',
            ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now())`;
      }
      for (const [member, event] of [
        [ids.memberA, ids.eventA],
        [ids.memberB, ids.eventB],
      ] as const) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${member}, ${ids.org}, ${member.slice(0, 12)}, 'applicant', 'registered')`;
        await tx`INSERT INTO public.applications (org_id, user_id, year, event_id, status, agrees_to_principles)
          VALUES (${ids.org}, ${member}, ${YEAR}, ${event}, 'pending', true)`;
      }
    });
  });

  beforeEach(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.applications SET status = 'pending' WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.profiles SET status = 'registered', role = 'applicant' WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.events SET status = 'published' WHERE org_id = ${ids.org}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("waits for an archive in flight, then refuses the promote and writes nothing", async () => {
    // Arrange: the holder archives event A and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.eventA}`;

      // Act: the promote queues on event A's FOR SHARE behind the archive.
      const promote = promoteToActive(ids.org, [ids.memberA], { year: YEAR });
      promote.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the promote reads the committed archive. A check before the lock would have promoted.
      await expect(promote).rejects.toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: ids.eventA } });
      await expectNothingWritten();
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("refuses the whole batch when one of its events is archived, naming that event", async () => {
    await sql()`UPDATE public.events SET status = 'archived' WHERE id = ${ids.eventB}`;

    await expect(promoteToActive(ids.org, [ids.memberA, ids.memberB], { year: YEAR })).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      extra: { eventId: ids.eventB, eventIds: [ids.eventB] },
    });
    await expectNothingWritten();
  });

  it("promotes the batch when every event is published", async () => {
    await expect(promoteToActive(ids.org, [ids.memberA, ids.memberB], { year: YEAR })).resolves.toEqual({
      promoted: 2,
    });
  });
});
