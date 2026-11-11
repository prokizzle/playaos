// @vitest-environment node

/**
 * Writers that decide which event owns a year's important dates serialize on the org row
 * (playa-0i3qp.11.81): createOrgEvent, updateOrgEvent with a start date, an annual insertImportantDate
 * and the camp-year lifecycle's rollover (rolloverCampYear, and rollover_year_into_event inside it)
 * each take organizations FOR NO KEY UPDATE first. Without it, each read the other's pre-commit state
 * and left the year's dates event_id NULL in a year that has a single owner.
 *
 * Each case holds one side open mid-transaction, starts the other through the real writer, waits
 * until it is blocked by the open side, then commits and checks the result. The re-date cases also
 * check that queueing behind another event (E2) closes no lock cycle (40P01).
 * Runs only under `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

const { createOrgEvent, updateOrgEvent } = await import("../org/event-writes");
const { linkYearDates } = await import("./link-year-dates");
const { lockOrgYearOwnership } = await import("../participation/org-lock");
const { insertImportantDate, lockWritableImportantDate } = await import("../settings/important-dates-admin");
const { rolloverCampYear } = await import("../settings/camp-year-lifecycle");
const { assertEventsWritable } = await import("../org/event-writable");
const { dbAdmin } = await import("@playa-os/db/client");
const { events, importantDates } = await import("@playa-os/db/schema");
const { and, eq, sql } = await import("drizzle-orm");

const YEAR = 2052;
const ACTOR = randomUUID();
const orgs = {
  createThenRollover: randomUUID(),
  rolloverThenCreate: randomUUID(),
  createThenAnnualDate: randomUUID(),
  redateBesideDateEdit: randomUUID(),
  redateBesideArchive: randomUUID(),
  redateBesideSourceEdit: randomUUID(),
  redateBesidePromote: randomUUID(),
};
/** Re-date cases: E is a draft moving from YEAR to YEAR + 1; E2 then owns YEAR alone. */
/** In the lock-order cases E2.id < E.id, the order a cycle needs (Copilot 4532112973). */
const lowId = () => `0${randomUUID().slice(1)}`;
const highId = () => `f${randomUUID().slice(1)}`;
const moving = {
  redateBesideDateEdit: randomUUID(),
  redateBesideArchive: randomUUID(),
  redateBesideSourceEdit: highId(),
  redateBesidePromote: highId(),
};
const peer = {
  redateBesideDateEdit: randomUUID(),
  redateBesideArchive: randomUUID(),
  redateBesideSourceEdit: lowId(),
  redateBesidePromote: lowId(),
};
type RedateKey = keyof typeof moving;
const inYear = (year: number) => ({ startDate: `${year}-08-25`, endDate: `${year}-09-02`, timezone: "UTC" });

async function backendPid(tx: { execute: (q: ReturnType<typeof sql>) => Promise<unknown> }): Promise<number> {
  const [row] = (await tx.execute(sql`SELECT pg_backend_pid() AS pid`)) as { pid: number }[];
  if (!row) throw new Error("no backend pid");
  return row.pid;
}

/** Resolve once some backend waits on a lock `blockerPid` holds. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await (client as postgres.Sql)<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the open transaction");
}

/** How many backends wait on a lock `blockerPid` holds or is queued for. */
async function waitersOn(blockerPid: number) {
  const [row] = await (client as postgres.Sql)<{ waiting: number }[]>`
    SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
  return row?.waiting ?? 0;
}

async function eventIdsOf(orgId: string, year: number) {
  if (!client) return [];
  const rows = await client<{ event_id: string | null }[]>`
    SELECT event_id FROM public.important_dates WHERE org_id = ${orgId} AND year = ${year} ORDER BY title`;
  return rows.map((row) => row.event_id);
}

/** What createOrgEvent does inside its transaction, held open by the caller. */
async function openCreate(tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0], orgId: string) {
  await lockOrgYearOwnership(tx, orgId);
  const [row] = await tx
    .insert(events)
    .values({ orgId, slug: "burn", name: "Burn", status: "draft", ...inYear(YEAR) })
    .returning({ id: events.id });
  if (!row) throw new Error("event insert returned no row");
  await linkYearDates(tx, orgId, YEAR);
  return row.id;
}

describe.skipIf(!client)("year-ownership writers serialize on the org row (playa-0i3qp.11.81)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const [key, id] of Object.entries(orgs)) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, ${`Owner ${key}`}, ${`owner-${id}`})`;
      }
      for (const id of [orgs.createThenRollover, orgs.rolloverThenCreate]) {
        await tx`INSERT INTO public.camp_years (year, org_id, status) VALUES (${YEAR - 1}, ${id}, 'finalized')`;
        await tx`INSERT INTO public.important_dates (org_id, title, date, year, category) VALUES
          (${id}, 'Build week', ${`${YEAR - 1}-08-20`}, ${YEAR - 1}, 'event')`;
      }
      for (const key of Object.keys(moving) as RedateKey[]) {
        const id = orgs[key];
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
          VALUES (${moving[key]}, ${id}, 'burn', 'Burn', 'draft', ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'UTC')`;
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
          VALUES (${peer[key]}, ${id}, 'regional', 'Regional', 'published', ${`${YEAR}-03-01`}, ${`${YEAR}-03-02`}, 'UTC', now())`;
        // Two events in YEAR: its dates are nobody's yet. YEAR + 1 has no event.
        await tx`INSERT INTO public.important_dates (org_id, title, date, year, category) VALUES
          (${id}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event'),
          (${id}, 'Dues due', ${`${YEAR}-06-01`}, ${YEAR}, 'dues'),
          (${id}, 'Next year', ${`${YEAR + 1}-06-01`}, ${YEAR + 1}, 'dues')`;
      }
    });
  });

  afterAll(async () => {
    if (!client) return;
    const ids = Object.values(orgs);
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.important_dates WHERE org_id = ANY(${ids})`;
      // The lifecycle rollover maps the year it starts and records its provenance.
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.camp_years SET rolled_from_year = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${ids})`;
    });
    await client.end();
  });

  it("a rollover racing an event create waits for it and gives its clones to the new event", async () => {
    const orgId = orgs.createThenRollover;
    let rollover: Promise<unknown> | undefined;
    const eventId = await dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      const id = await openCreate(tx, orgId);
      rollover = rolloverCampYear(orgId, YEAR - 1);
      rollover.catch(() => undefined);
      await waitForBlockedBy(pid);
      return id;
    });

    await expect(rollover).resolves.toBeDefined();
    expect(await eventIdsOf(orgId, YEAR)).toEqual([eventId]);
  });

  it("an event create racing a rollover waits for it and takes the clones", async () => {
    const orgId = orgs.rolloverThenCreate;
    let create: ReturnType<typeof createOrgEvent> | undefined;
    // The clone step held open, with no event for the year yet, flagged as the lifecycle flags it.
    // The function takes the org row first, so the create queues behind it.
    await (client as postgres.Sql).begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await withLegacyAnnualSeed(
        tx,
        (s) => s`SELECT public.rollover_year_into_event(${orgId}::uuid, ${YEAR - 1}, ${YEAR}, NULL)`,
      );
      create = createOrgEvent({ orgId, actorProfileId: ACTOR }, { slug: "burn", name: "Burn", ...inYear(YEAR) });
      create.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    const event = await create;
    expect(await eventIdsOf(orgId, YEAR)).toEqual([event?.id]);
  });

  it("an annual date insert racing an event create waits for it and joins the event", async () => {
    const orgId = orgs.createThenAnnualDate;
    let insert: Promise<void> | undefined;
    const eventId = await dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      const id = await openCreate(tx, orgId);
      insert = insertImportantDate(orgId, {
        title: "Gate opens",
        description: "",
        date: `${YEAR}-08-24`,
        endDate: null,
        category: "event",
        notifyDaysBefore: [],
        year: YEAR,
        eventId: null,
        isSystem: false,
      });
      insert.catch(() => undefined);
      await waitForBlockedBy(pid);
      return id;
    });

    await expect(insert).resolves.toBeUndefined();
    expect(await eventIdsOf(orgId, YEAR)).toEqual([eventId]);
  });

  it("a re-date links the year it left to E2 after a pending E2 date edit, without a deadlock", async () => {
    if (!client) return;
    const key = "redateBesideDateEdit";
    const orgId = orgs[key];
    const [date] = await client<{ id: string }[]>`
      SELECT id FROM public.important_dates WHERE org_id = ${orgId} AND title = 'Build week'`;
    let redate: ReturnType<typeof updateOrgEvent> | undefined;
    // The portal's E2-scoped edit of a NULL-event date: E2 FOR SHARE, then the row, held open.
    await dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      const row = await lockWritableImportantDate(tx, orgId, date?.id ?? "", {
        lock: "no key update",
        scopeEventId: peer[key],
      });
      redate = updateOrgEvent({ orgId, actorProfileId: ACTOR }, moving[key], inYear(YEAR + 1));
      redate.catch(() => undefined);
      await waitForBlockedBy(pid);
      await tx
        .update(importantDates)
        .set({ title: "Build week (moved)" })
        .where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, row?.id ?? "")));
    });

    await expect(redate).resolves.toMatchObject({ id: moving[key] });
    expect(await eventIdsOf(orgId, YEAR)).toEqual([peer[key], peer[key]]);
    expect(await eventIdsOf(orgId, YEAR + 1)).toEqual([moving[key]]);
  });

  it("a re-date waiting on E2's archive leaves the year it left unlinked", async () => {
    const key = "redateBesideArchive";
    const orgId = orgs[key];
    let redate: ReturnType<typeof updateOrgEvent> | undefined;
    // archiveOrgEvent's order: E2 FOR UPDATE, then the status change, held open.
    await dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.orgId, orgId), eq(events.id, peer[key])))
        .for("update");
      redate = updateOrgEvent({ orgId, actorProfileId: ACTOR }, moving[key], inYear(YEAR + 1));
      redate.catch(() => undefined);
      await waitForBlockedBy(pid);
      await tx
        .update(events)
        .set({ status: "archived", archivedAt: sql`now()` })
        .where(and(eq(events.orgId, orgId), eq(events.id, peer[key])));
    });

    await expect(redate).resolves.toMatchObject({ id: moving[key] });
    expect(await eventIdsOf(orgId, YEAR)).toEqual([null, null]);
    expect(await eventIdsOf(orgId, YEAR + 1)).toEqual([moving[key]]);
  });

  it("a re-date queues on E2 before E, so a source-only edit holding E2 can still take E", async () => {
    const key = "redateBesideSourceEdit";
    const orgId = orgs[key];
    let redate: ReturnType<typeof updateOrgEvent> | undefined;
    // A source-only edit of E naming E2 (lockEventAndSource): E2 then E FOR UPDATE, id order.
    // Hold it after E2; the re-date must not take E first or the edit's next lock closes a cycle.
    await dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.orgId, orgId), eq(events.id, peer[key])))
        .for("update");
      redate = updateOrgEvent({ orgId, actorProfileId: ACTOR }, moving[key], inYear(YEAR + 1));
      redate.catch(() => undefined);
      await waitForBlockedBy(pid);
      await tx.execute(sql`SET LOCAL lock_timeout = '1s'`);
      await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.orgId, orgId), eq(events.id, moving[key])))
        .for("update");
    });

    await expect(redate).resolves.toMatchObject({ id: moving[key] });
    expect(await eventIdsOf(orgId, YEAR)).toEqual([peer[key], peer[key]]);
    expect(await eventIdsOf(orgId, YEAR + 1)).toEqual([moving[key]]);
  });

  it("a re-date queues behind promoteToActive's id-ordered lock on E2 rather than on E", async () => {
    if (!client) return;
    const key = "redateBesidePromote";
    const orgId = orgs[key];
    let redate: ReturnType<typeof updateOrgEvent> | undefined;
    const released = Promise.withResolvers<void>();
    const held = Promise.withResolvers<number>();
    // A third session holds E FOR KEY SHARE, pausing the promote between its E2 and E locks.
    const keyShare = client.begin(async (tx) => {
      const [row] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SELECT id FROM public.events WHERE id = ${moving[key]} FOR KEY SHARE`;
      held.resolve(row?.pid ?? 0);
      await released.promise;
    });
    keyShare.catch(() => undefined);
    const keySharePid = await held.promise;
    const promote = dbAdmin.transaction(async (tx) => {
      const pid = await backendPid(tx);
      const locking = assertEventsWritable(tx, orgId, [peer[key], moving[key]], { lock: "update" });
      locking.catch(() => undefined);
      try {
        await waitForBlockedBy(keySharePid);
        redate = updateOrgEvent({ orgId, actorProfileId: ACTOR }, moving[key], inYear(YEAR + 1));
        redate.catch(() => undefined);
        await waitForBlockedBy(pid);
        // Only the promote waits on the key-share session: the re-date waits on E2, behind the promote.
        expect(await waitersOn(keySharePid)).toBe(1);
      } finally {
        released.resolve();
      }
      await locking;
    });

    await expect(promote).resolves.toBeUndefined();
    await expect(keyShare).resolves.toBeUndefined();

    await expect(redate).resolves.toMatchObject({ id: moving[key] });
    expect(await eventIdsOf(orgId, YEAR + 1)).toEqual([moving[key]]);
  });
});
