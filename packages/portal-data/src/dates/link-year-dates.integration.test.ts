// @vitest-environment node

/**
 * A new event that owns its start year takes the year's unlinked important dates (playa-0i3qp.11.81).
 * The UPDATE and its year-ownership check are the behaviour, so this creates real events through
 * `createOrgEvent` on an isolated local Supabase database. The race case holds an event FOR UPDATE
 * and links while a date edit runs, as a start-year change does; the edit must queue on the event,
 * not deadlock with it (40P01). Runs only under `pnpm test:rls`
 * (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

const databaseUrl = process.env.DATABASE_URL;
const requested = !!process.env.REQUIRE_RLS_TESTS;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("REQUIRE_RLS_TESTS needs DATABASE_URL pointing at an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const { createOrgEvent } = await import("../org/event-writes");
const { linkYearDates } = await import("./link-year-dates");
const { lockWritableImportantDate } = await import("../settings/important-dates-admin");
const { dbAdmin } = await import("@playa-os/db/client");
const { events, importantDates } = await import("@playa-os/db/schema");
const { and, eq, sql } = await import("drizzle-orm");

const YEAR = 2048;
/** One camp per case. */
const orgs = { owner: randomUUID(), shared: randomUUID(), archivedPeer: randomUUID(), race: randomUUID() };
const RACE_EVENT = randomUUID();
const ACTOR = randomUUID();
const dated = { startDate: `${YEAR}-08-25`, endDate: `${YEAR}-09-02`, timezone: "UTC" };

/** Resolve once some backend waits on a lock `blockerPid` holds. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await (client as postgres.Sql)<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the event edit");
}

async function datesOf(orgId: string) {
  if (!client) return [];
  return client<{ title: string; year: number; event_id: string | null }[]>`
    SELECT title, year, event_id FROM public.important_dates WHERE org_id = ${orgId} ORDER BY title`;
}

describe.skipIf(!client)("createOrgEvent links its year's unlinked dates (playa-0i3qp.11.81)", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const [key, id] of Object.entries(orgs)) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, ${`Link ${key}`}, ${`link-${id}`})`;
        // Rolled over before any event existed: annual rows in YEAR, plus one in another year.
        await tx`INSERT INTO public.important_dates (org_id, title, date, year, category) VALUES
          (${id}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event'),
          (${id}, 'Dues due', ${`${YEAR}-06-01`}, ${YEAR}, 'dues'),
          (${id}, 'Next year', ${`${YEAR + 1}-06-01`}, ${YEAR + 1}, 'dues')`;
      }
      await tx`INSERT INTO public.events (org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${orgs.shared}, 'regional', 'Regional', 'published', ${`${YEAR}-03-01`}, ${`${YEAR}-03-02`}, 'UTC', now())`;
      await tx`INSERT INTO public.events (org_id, slug, name, status, start_date, end_date, timezone, published_at, archived_at)
        VALUES (${orgs.archivedPeer}, 'old', 'Old', 'archived', ${`${YEAR}-03-01`}, ${`${YEAR}-03-02`}, 'UTC', now(), now())`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${RACE_EVENT}, ${orgs.race}, 'burn', 'Burn', 'published', ${dated.startDate}, ${dated.endDate}, 'UTC', now())`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const ids = Object.values(orgs);
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.important_dates WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${ids})`;
    });
    await client.end();
  });

  it("links the year's unlinked dates when the new event is the year's only event", async () => {
    const event = await createOrgEvent(
      { orgId: orgs.owner, actorProfileId: ACTOR },
      { slug: "burn", name: "Burn", ...dated },
    );

    expect(await datesOf(orgs.owner)).toEqual([
      { title: "Build week", year: YEAR, event_id: event.id },
      { title: "Dues due", year: YEAR, event_id: event.id },
      // Another year's dates are not this event's.
      { title: "Next year", year: YEAR + 1, event_id: null },
    ]);
  });

  it.each([
    ["another event", "shared"],
    ["an archived event", "archivedPeer"],
  ] as const)("leaves the dates unlinked when the year already has %s", async (_name, key) => {
    await createOrgEvent({ orgId: orgs[key], actorProfileId: ACTOR }, { slug: "burn", name: "Burn", ...dated });

    expect((await datesOf(orgs[key])).map((row) => row.event_id)).toEqual([null, null, null]);
  });

  it("queues a date edit behind an event edit that links the year's dates, without a deadlock", async () => {
    if (!client) return;
    const [date] = await client<{ id: string }[]>`
      SELECT id FROM public.important_dates WHERE org_id = ${orgs.race} AND title = 'Build week'`;
    let edit: Promise<unknown> | undefined;
    // updateOrgEvent's order on a start-year change: the event FOR UPDATE, then the link.
    await dbAdmin.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(sql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.orgId, orgs.race), eq(events.id, RACE_EVENT)))
        .for("update");
      // The portal's event-scoped edit of a legacy NULL-event date: it checks the rendered event.
      edit = dbAdmin.transaction(async (other) => {
        const row = await lockWritableImportantDate(other, orgs.race, date?.id ?? "", {
          lock: "no key update",
          scopeEventId: RACE_EVENT,
        });
        await other
          .update(importantDates)
          .set({ title: "Build week (moved)" })
          .where(and(eq(importantDates.orgId, orgs.race), eq(importantDates.id, row?.id ?? "")));
      });
      edit.catch(() => undefined);
      await waitForBlockedBy(pid);
      expect(await linkYearDates(tx, orgs.race, YEAR)).toEqual({ year: YEAR, eventId: RACE_EVENT, linked: 2 });
    });

    await expect(edit).resolves.toBeUndefined();
    expect(await datesOf(orgs.race)).toEqual([
      { title: "Build week (moved)", year: YEAR, event_id: RACE_EVENT },
      { title: "Dues due", year: YEAR, event_id: RACE_EVENT },
      { title: "Next year", year: YEAR + 1, event_id: null },
    ]);
  });
});
