// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

/**
 * A member's own checklist writes against the member's registration, on an isolated local Postgres
 * (#2366 review, event-row-lock-order.md).
 *
 * Registration holds the member's profile FOR UPDATE and then waits for the event FOR UPDATE. A first
 * progress insert takes the profile FOR KEY SHARE through its foreign key. A writer that already held
 * the event FOR SHARE by then deadlocked with the registration (40P01). The writers now lock the
 * profile before the event, so they wait holding no event lock.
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

const { createOwnCustomChecklistItem, setOwnOnboardingProgress } = await import("./member-checklist-writes");
const { registerForEvent } = await import("../members/event-registration");

const ids = {
  org: randomUUID(),
  event: randomUUID(),
  member: randomUUID(),
  category: randomUUID(),
  item: randomUUID(),
};
const actor = { orgId: ids.org, profileId: ids.member, seesDrafts: false };
const scope = { eventId: ids.event };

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

describe.skipIf(!enabled)("member checklist writes against registration (#2366 review)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Checklist Lock Camp', ${`checklist-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 8)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'checklist-lock', 'Checklist Lock', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.checklist_categories (id, org_id, name) VALUES (${ids.category}, ${ids.org}, 'Prep')`;
      await tx`INSERT INTO public.checklist_items (id, org_id, category_id, name)
        VALUES (${ids.item}, ${ids.org}, ${ids.category}, 'Water')`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.member_checklist_progress WHERE org_id = ${ids.org}`;
    await sql()`DELETE FROM public.member_custom_checklist_items WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.member_checklist_progress WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_custom_checklist_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.checklist_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.checklist_categories WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("waits on the registration's profile lock holding no event lock, so registration takes the event", async () => {
    let write: ReturnType<typeof setOwnOnboardingProgress> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SET LOCAL lock_timeout = '3s'`;
      // Registration's locks up to the event: org KEY SHARE, then the member's profile FOR UPDATE.
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member} FOR UPDATE`;
      write = setOwnOnboardingProgress(actor, { itemId: ids.item, completed: true, scope });
      write.catch(() => undefined);
      await waitForBlockedBy(pid);
      // Registration's next lock. A writer holding the event FOR SHARE here would deadlock it.
      await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
    });

    await expect(write).resolves.toMatchObject({ ok: true });
  });

  it("runs the member's real registration alongside a first progress insert and a create (5 rounds)", async () => {
    for (let round = 0; round < 5; round++) {
      await sql()`DELETE FROM public.member_checklist_progress WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.member_custom_checklist_items WHERE org_id = ${ids.org}`;
      const results = await Promise.allSettled([
        registerForEvent({ orgId: ids.org, profileId: ids.member, eventId: ids.event }),
        setOwnOnboardingProgress(actor, { itemId: ids.item, completed: true, scope }),
        createOwnCustomChecklistItem(actor, { categoryId: ids.category, name: `Socks ${round}`, scope }),
      ]);
      for (const result of results) {
        expect(result, `round ${round}`).toMatchObject({ status: "fulfilled" });
      }
    }
  });
});
