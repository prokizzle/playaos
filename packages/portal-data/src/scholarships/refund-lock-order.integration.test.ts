// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

/**
 * A scholarship delete or status change keeps the lattice order against a refund on the same event,
 * on an isolated local Postgres (#2397 review; context/knowledge/patterns/event-row-lock-order.md).
 *
 * The holder plays a refund: a dues refund with an assigned bike moves the rental to
 * `pending_payment`, and the bike window trigger takes the event FOR UPDATE; then the refund resets
 * the member's scholarship. When the writer locked the scholarship first, it waited for the event
 * FOR SHARE while the refund waited for the scholarship (40P01). The writer now holds the event
 * first, so it queues behind the refund holding nothing, the refund's scholarship update goes
 * through, and both commit. No sleeps: each step waits until the expected backend is blocked.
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
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { deleteScholarship, updateScholarshipStatus } = await import("./write");

const YEAR = 2045;
const ids = { org: randomUUID(), event: randomUUID(), member: randomUUID(), scholarship: randomUUID() };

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

/**
 * Hold the event as a refund does, start `write`, wait until it queues on the event, then reset the
 * scholarship as the refund's reversal does and commit. Returns the writer's result.
 */
async function raceRefund<T>(write: () => Promise<T>): Promise<T> {
  const holder = await sql().reserve();
  try {
    await holder`BEGIN`;
    const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await holder`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;

    const pending = write();
    pending.catch(() => undefined);
    await waitForBlockedBy(pid);

    // Must not wait: the writer holds no lock on the scholarship while it queues on the event.
    await holder`UPDATE public.scholarships SET status = 'assigned', used_at = NULL
      WHERE org_id = ${ids.org} AND id = ${ids.scholarship}`;
    await holder`COMMIT`;
    return await pending;
  } finally {
    await holder`ROLLBACK`.catch(() => undefined);
    holder.release();
  }
}

describe.skipIf(!enabled)("scholarship writers lock the event before the row against a refund (#2397 review)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Refund Lock Camp', ${`refund-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, first_name, last_name, email)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 8)}, 'member', 'active', 'Refund', 'Member',
          ${`refund-lock-${ids.org}@example.test`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset, published_at)
        VALUES (${ids.event}, ${ids.org}, 'refund-lock', 'Refund Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp', now())`;
      // An event scholarship's member must take part in its event (scholarships_event_participant_fkey).
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed', 'attending')`;
    });
  });

  beforeEach(async () => {
    // A used scholarship with no discount code, so no Givebutter call is under test.
    await sql()`DELETE FROM public.scholarships WHERE org_id = ${ids.org}`;
    await sql()`INSERT INTO public.scholarships (id, org_id, user_id, event_id, year, promo_code, discount_amount, status, used_at)
      VALUES (${ids.scholarship}, ${ids.org}, ${ids.member}, ${ids.event}, ${YEAR}, 'REFUNDLOCK', 100, 'used', now())`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.scholarships WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("a delete queued behind the refund completes after it", async () => {
    if (!db) throw new Error("no database");

    const result = await raceRefund(() => deleteScholarship({ db, orgId: ids.org, scholarshipId: ids.scholarship }));

    expect(result).toEqual({ ok: true, value: { id: ids.scholarship } });
    const rows = await sql()`SELECT id FROM public.scholarships WHERE id = ${ids.scholarship}`;
    expect(rows).toHaveLength(0);
  });

  it("an expiry queued behind the refund applies to the refund's reset row", async () => {
    if (!db) throw new Error("no database");

    const result = await raceRefund(() =>
      updateScholarshipStatus({ db, orgId: ids.org, scholarshipId: ids.scholarship, status: "expired" }),
    );

    // The refund moved the row back to assigned first, so assigned -> expired is the transition.
    expect(result).toMatchObject({ ok: true, value: { status: "expired" } });
    const [row] = await sql()<{ status: string }[]>`
      SELECT status FROM public.scholarships WHERE id = ${ids.scholarship}`;
    expect(row?.status).toBe("expired");
  });
});
