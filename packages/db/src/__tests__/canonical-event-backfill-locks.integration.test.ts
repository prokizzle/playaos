// @vitest-environment node

import { campYearEventId } from "@playa-os/portal-data/settings/camp-year-event-id";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { acquireBackfillLocks, type BackfillLockRetry } from "../../../../scripts/backfill-locks";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

/**
 * playa-0i3qp.11.44: a member write that holds profiles (ROW EXCLUSIVE) and then writes applications
 * closes a cycle with the backfill, which holds applications IN SHARE MODE and waits on profiles.
 * The first test shows the plain lock sequence deadlocks; the others show acquireBackfillLocks backs
 * off so the member write commits, including when the member starts waiting on a table the backfill
 * already holds while other writers hold the tables after it.
 *
 * It runs in scripts/test-rls.sh under its own gate. It locks every org row and seven tables but
 * asserts only on its own fixture, so unlike the backfill suites it does not depend on what other
 * suites leave behind. The run is sequential (maxWorkers=1), so those locks never meet another file.
 */

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_CANONICAL_EVENT_BACKFILL_LOCK_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_CANONICAL_EVENT_BACKFILL_LOCK_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;
const ids = { org: randomUUID(), profile: randomUUID(), event: randomUUID(), application: randomUUID() };
const YEAR = 2037;
const DEADLOCK = "40P01";

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function codeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;
}

async function waitForShareWaitOnProfiles(sql: postgres.Sql) {
  for (let i = 0; i < 200; i += 1) {
    const [row] = await sql<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_locks
      WHERE relation = 'public.profiles'::regclass AND mode = 'ShareLock' AND NOT granted`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The backfill never queued for its SHARE lock on profiles");
}

/**
 * A member-style writer: org FOR KEY SHARE, then the profile. `profileHeld` resolves once it holds
 * profiles, so the caller starts the backfill only then; once `proceed` resolves, the writer updates
 * the application, which closes the cycle if the backfill still holds applications.
 */
function memberWrite(sql: postgres.Sql, proceed: () => Promise<void>) {
  const profileHeld = deferred();
  const done = sql.begin(async (tx) => {
    await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
    await tx`UPDATE public.profiles SET referral_code = referral_code WHERE id = ${ids.profile}`;
    profileHeld.resolve();
    await proceed();
    await tx`UPDATE public.applications SET agrees_to_principles = true WHERE id = ${ids.application}`;
    return "committed";
  });
  return { done, profileHeld: profileHeld.promise };
}

/** Holds ROW EXCLUSIVE on a table, as a writer mid-transaction does, until `release` resolves. */
function holdRowExclusive(sql: postgres.Sql, table: string, release: Promise<void>) {
  const held = deferred();
  const done = sql.begin(async (tx) => {
    await tx`LOCK TABLE ${tx(`public.${table}`)} IN ROW EXCLUSIVE MODE`;
    held.resolve();
    await release;
  });
  return { done, held: held.promise };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe.skipIf(!client)("canonical event backfill locks vs a two-table member write", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Backfill Lock Camp', ${`backfill-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.profile}, ${ids.org}, ${ids.profile.slice(0, 8)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'backfill-lock', 'Backfill Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles)
        VALUES (${ids.application}, ${ids.org}, ${ids.profile}, ${YEAR}, ${ids.event}, 'approved', true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
  });

  it("deadlocks when the backfill takes its locks without a timeout", async () => {
    if (!client) return;
    const member = memberWrite(client, () => waitForShareWaitOnProfiles(client));
    await member.profileHeld;
    const backfill = client.begin(async (tx) => {
      await tx`SELECT id FROM public.organizations ORDER BY id FOR NO KEY UPDATE`;
      await tx`LOCK TABLE public.camp_years, public.member_camp_years, public.summer_camp_events,
        public.summer_camp_rsvps, public.applications, public.profiles, public.organizations IN SHARE MODE`;
    });
    const results = await Promise.allSettled([backfill, member.done]);
    const codes = results.map((result) => (result.status === "rejected" ? codeOf(result.reason) : "ok"));
    expect(codes).toContain(DEADLOCK);
  });

  it("backs off and retries, so the member write commits", async () => {
    if (!client) return;
    const retries: BackfillLockRetry[] = [];
    const firstRetry = deferred();
    const member = memberWrite(client, () => firstRetry.promise);
    await member.profileHeld;
    const backfill = client.begin((tx) =>
      acquireBackfillLocks(tx, {
        backoffMs: 50,
        log: (retry) => {
          retries.push(retry);
          firstRetry.resolve();
        },
      }),
    );
    const [backfillResult, memberResult] = await Promise.allSettled([backfill, member.done]);

    expect(memberResult).toEqual({ status: "fulfilled", value: "committed" });
    expect(backfillResult.status).toBe("fulfilled");
    if (backfillResult.status !== "fulfilled") return;
    expect(backfillResult.value.attempts).toBeGreaterThanOrEqual(2);
    expect(retries[0]).toMatchObject({ event: "canonical_event_backfill_lock_retry", attempt: 1, table: "profiles" });
  });

  it("lets a member write commit when it waits on a held table while later tables are busy", async () => {
    if (!client || !databaseUrl) return;
    // Four sessions at once (two holders, the member, the backfill), so a pool of its own: on the shared
    // pool of three the backfill would not start until a holder released.
    const sql = postgres(databaseUrl, { max: 4, prepare: false });
    // The member holds profiles and then writes member_camp_years. Two other writers hold the summer
    // tables, which come after member_camp_years in the lock order, and release them 400ms apart. A
    // backfill that waited on each of them while holding member_camp_years would reach profiles after
    // the member's deadlock_timeout began, so the member's detector could fire first (Copilot on #2403).
    const releaseEvents = deferred();
    const releaseRsvps = deferred();
    const summerEvents = holdRowExclusive(sql, "summer_camp_events", releaseEvents.promise);
    const summerRsvps = holdRowExclusive(sql, "summer_camp_rsvps", releaseRsvps.promise);
    await Promise.all([summerEvents.held, summerRsvps.held]);
    const backfillStarted = deferred();
    const member = sql.begin(async (tx) => {
      await tx`LOCK TABLE public.profiles IN ROW EXCLUSIVE MODE`;
      await backfillStarted.promise;
      await sleep(100);
      await tx`LOCK TABLE public.member_camp_years IN ROW EXCLUSIVE MODE`;
      return "committed";
    });
    const backfill = sql.begin((tx) => {
      backfillStarted.resolve();
      return acquireBackfillLocks(tx, { maxAttempts: 40, backoffMs: 25, log: () => undefined });
    });
    const releases = (async () => {
      await sleep(400);
      releaseEvents.resolve();
      await sleep(400);
      releaseRsvps.resolve();
    })();
    const [memberResult, backfillResult] = await Promise.allSettled([member, backfill]);
    await Promise.all([releases, summerEvents.done, summerRsvps.done]);
    await sql.end();

    expect(memberResult).toEqual({ status: "fulfilled", value: "committed" });
    expect(backfillResult.status).toBe("fulfilled");
  });

  it("fails loudly once its attempts run out", async () => {
    if (!client) return;
    const release = deferred();
    const held = deferred();
    const holder = client.begin(async (tx) => {
      await tx`UPDATE public.profiles SET referral_code = referral_code WHERE id = ${ids.profile}`;
      held.resolve();
      await release.promise;
    });
    await held.promise;
    const retries: BackfillLockRetry[] = [];
    try {
      const attempt = client.begin((tx) =>
        acquireBackfillLocks(tx, { maxAttempts: 2, backoffMs: 10, log: (retry) => retries.push(retry) }),
      );
      await expect(attempt).rejects.toThrow(
        /after 2 attempts \(last blocked on profiles.*rerun when member traffic is low/,
      );
    } finally {
      release.resolve();
      await holder;
    }
    expect(retries).toHaveLength(1);
  });
});

/**
 * playa-0i3qp.11.5.15: once the backfill holds its locks it still waits on rows, and a row lock takes
 * only ROW SHARE on its table, which the NOWAIT acquisition does not see. A writer that holds such a
 * row and then writes a SHARE-locked table closes a cycle after acquisition:
 * - a participation writer holds the member's profile FOR UPDATE, then writes member_camp_years,
 *   while the backfill's event_participations insert waits on that profile through its foreign key;
 * - a writer holds an events row (here an uncommitted insert of the year's event), then writes
 *   camp_years, while the backfill's insert of the same event waits on it. This is the shape of the
 *   lifecycle suite's cleanup that deadlocked the backfill on #2442.
 * In both, the backfill must give up its wait before the deadlock detector fires, roll back to
 * release its SHARE locks so the writer commits, and then finish on a retry.
 */
const rowIds = {
  memberOrg: randomUUID(),
  memberProfile: randomUUID(),
  memberYear: randomUUID(),
  eventOrg: randomUUID(),
};
const ROW_YEAR = 2038;

/** The backend whose wait is blocked by `pid`, once there is one. */
async function waitForBlockedBy(sql: postgres.Sql, pid: number): Promise<number> {
  for (let i = 0; i < 500; i += 1) {
    const [row] = await sql<{ pid: number }[]>`
      SELECT pid FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid)) LIMIT 1`;
    if (row) return row.pid;
    await sleep(10);
  }
  throw new Error(`No backend waited on ${pid}`);
}

/** Table locks `pid` holds in SHARE mode on the backfill's legacy tables. */
async function shareLocksHeldBy(sql: postgres.Sql, pid: number): Promise<string[]> {
  const rows = await sql<{ relation: string }[]>`
    SELECT relation::regclass::text AS relation FROM pg_locks
    WHERE pid = ${pid} AND locktype = 'relation' AND mode = 'ShareLock' AND granted`;
  return rows.map((row) => row.relation);
}

/**
 * Runs the backfill (dry run) against `writer`, a transaction that takes a row the backfill will wait
 * on and then, once the backfill waits on it, writes a SHARE-locked table. Returns both outcomes in
 * finish order, plus the retries and the SHARE locks the backfill held while it backed off.
 */
async function raceBackfill(
  sql: postgres.Sql,
  writer: (tx: postgres.TransactionSql, blocked: () => Promise<void>) => Promise<void>,
) {
  const retries: BackfillLockRetry[] = [];
  const heldWhileBackingOff: string[][] = [];
  const finished: string[] = [];
  let backfillPid: number | undefined;
  const writerHeld = deferred();
  const writerDone = sql
    .begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await writer(tx, async () => {
        writerHeld.resolve();
        backfillPid = await waitForBlockedBy(sql, pid);
      });
      return "committed";
    })
    .finally(() => finished.push("writer"));
  await writerHeld.promise;
  const backfillDone = backfillCanonicalEvents(sql, false, {
    backoffMs: 25,
    maxAttempts: 40,
    log: (retry) => retries.push(retry),
    sleep: async (ms) => {
      if (backfillPid !== undefined) heldWhileBackingOff.push(await shareLocksHeldBy(sql, backfillPid));
      await sleep(ms);
    },
  }).finally(() => finished.push("backfill"));
  const [writerResult, backfillResult] = await Promise.allSettled([writerDone, backfillDone]);
  return { writerResult, backfillResult, retries, heldWhileBackingOff, finished };
}

function expectBackfillYielded(outcome: Awaited<ReturnType<typeof raceBackfill>>) {
  const reason = outcome.backfillResult.status === "rejected" ? codeOf(outcome.backfillResult.reason) : undefined;
  expect(reason, "the backfill was not a deadlock victim").toBeUndefined();
  expect(outcome.writerResult).toEqual({ status: "fulfilled", value: "committed" });
  expect(outcome.backfillResult.status).toBe("fulfilled");
  expect(outcome.finished, "the writer commits while the backfill backs off").toEqual(["writer", "backfill"]);
  expect(outcome.retries[0]).toMatchObject({
    event: "canonical_event_backfill_lock_retry",
    attempt: 1,
    sqlstate: "55P03",
  });
  // Rolling the attempt's savepoint back released every SHARE table lock before the backoff.
  expect(outcome.heldWhileBackingOff.length).toBeGreaterThan(0);
  expect(outcome.heldWhileBackingOff.every((held) => held.length === 0)).toBe(true);
}

describe.skipIf(!client)("canonical event backfill vs a writer holding a row it waits on", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const org of [rowIds.memberOrg, rowIds.eventOrg]) {
        await tx`INSERT INTO public.organizations (id, name, slug, preset)
          VALUES (${org}, 'Backfill Row Lock Camp', ${`backfill-row-lock-${org}`}, 'theme_camp')`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${org}, ${ROW_YEAR}, 'planning')`;
      }
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${rowIds.memberProfile}, ${rowIds.memberOrg}, ${rowIds.memberProfile.slice(0, 8)}, 'member', 'active')`;
      await tx`INSERT INTO public.member_camp_years (id, org_id, user_id, year)
        VALUES (${rowIds.memberYear}, ${rowIds.memberOrg}, ${rowIds.memberProfile}, ${ROW_YEAR})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgIds = [rowIds.memberOrg, rowIds.eventOrg];
    await withLegacyAnnualSeed(client, async (tx) => {
      // The orgs first, as the backfill takes them, so this cleanup cannot close a cycle with a run.
      await tx`SELECT id FROM public.organizations WHERE id = ANY(${orgIds}) ORDER BY id FOR NO KEY UPDATE`;
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.profiles WHERE org_id = ANY(${orgIds})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${orgIds})`;
    });
  });

  it("yields to a participation writer that holds the profile and then writes member_camp_years", async () => {
    if (!databaseUrl) return;
    const sql = postgres(databaseUrl, { max: 4, prepare: false });
    try {
      const outcome = await raceBackfill(sql, async (tx, blocked) => {
        await tx`SELECT id FROM public.organizations WHERE id = ${rowIds.memberOrg} FOR KEY SHARE`;
        await tx`SELECT id FROM public.profiles WHERE id = ${rowIds.memberProfile} FOR UPDATE`;
        // The backfill's event_participations insert checks this profile through its foreign key.
        await blocked();
        await withLegacyAnnualSeed(
          tx,
          (sp) => sp`UPDATE public.member_camp_years SET updated_at = now() WHERE id = ${rowIds.memberYear}`,
        );
      });
      expectBackfillYielded(outcome);
    } finally {
      await sql.end();
    }
  });

  it("yields to a writer that holds the year's event row and then writes camp_years", async () => {
    if (!databaseUrl) return;
    const sql = postgres(databaseUrl, { max: 4, prepare: false });
    try {
      const outcome = await raceBackfill(sql, async (tx, blocked) => {
        await tx`INSERT INTO public.events (id, org_id, slug, name, status)
          VALUES (${campYearEventId(rowIds.eventOrg, ROW_YEAR)}, ${rowIds.eventOrg}, ${`camp-year-${ROW_YEAR}`},
            'Held event', 'draft')`;
        // The backfill inserts the same event and waits on this uncommitted row.
        await blocked();
        await withLegacyAnnualSeed(
          tx,
          (sp) =>
            sp`UPDATE public.camp_years SET status = status WHERE org_id = ${rowIds.eventOrg} AND year = ${ROW_YEAR}`,
        );
      });
      expectBackfillYielded(outcome);
    } finally {
      await sql.end();
    }
  });
});

afterAll(async () => {
  await client?.end();
});
