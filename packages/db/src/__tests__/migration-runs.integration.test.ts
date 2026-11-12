/**
 * public.migration_runs (playa-0i3qp.11.5.13 PR 2): the platform importer's run history and per-org lease.
 *
 * Runs under `pnpm test:rls` (REQUIRE_RLS_TESTS + DATABASE_URL). Proves, against the real migration:
 * - the row checks: kind/year, the ended_at rule, summary shape;
 * - the lease: one 'running' row per org, two concurrent acquirers yield exactly one winner, a stale
 *   run is expired and taken over only past the threshold, and a fenced write by an expired run is refused;
 * - "Clear stuck import" (PR 2b): clears only a run whose heartbeat stopped, records cleared_by and
 *   cleared_at, fences the cleared run and frees the org for the next acquire;
 * - access: anon, authenticated, rls_client and service_role hold no privilege and are refused at
 *   runtime; the connection role (dbAdmin's) owns the table and can select/insert/update/delete.
 *
 * The acquire, fence and release statements below are the ones the migration header documents.
 * The constraint and access cases run in rolled-back transactions. The lease cases need two
 * connections to see each other's commits, so they use a committed org fixture removed in afterAll.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__migration_runs_rollback__";
/** Must match the threshold in 20261112153000_migration_runs.sql and the platform lease code. */
const STALE_AFTER = "15 minutes";
const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";
const INSUFFICIENT_PRIVILEGE = "42501";
const DENIED_ROLES = ["anon", "authenticated", "rls_client", "service_role"] as const;
const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE"] as const;

type Sql = postgres.Sql | postgres.TransactionSql;

const errorCode = (err: unknown): string | undefined => (err as { code?: string }).code;

/** Run fn in a savepoint and return the SQLSTATE it raised, or null if it succeeded. */
const SAVEPOINT_ROLLBACK = "savepoint rollback";

/**
 * The SQLSTATE `fn` raises, or null when it succeeds. The savepoint is always rolled back, so a case
 * that succeeds (a running row, say) leaves nothing behind for the next case to collide with.
 */
async function codeOf(tx: postgres.TransactionSql, fn: (sp: postgres.TransactionSql) => Promise<unknown>) {
  try {
    await tx.savepoint(async (sp) => {
      await fn(sp);
      throw new Error(SAVEPOINT_ROLLBACK);
    });
    return "unreachable";
  } catch (err) {
    if (err instanceof Error && err.message === SAVEPOINT_ROLLBACK) return null;
    return errorCode(err) ?? "unknown";
  }
}

/** Must match CLEAR_STUCK_AFTER (180 seconds) in apps/platform/src/lib/migration-run-stuck.ts. */
const CLEAR_AFTER = "3 minutes";

/**
 * "Clear stuck import" (PR 2b), as apps/platform/src/lib/migration-runs.ts runs it: under the org
 * lock, only a running row whose heartbeat is older than CLEAR_AFTER. Returns the rows it cleared.
 */
async function clearStuck(sql: postgres.Sql, orgId: string, runId: string, clearedBy: string): Promise<number> {
  return sql.begin(async (tx) => {
    await tx`SELECT id FROM public.organizations WHERE id = ${orgId} FOR NO KEY UPDATE`;
    const rows = await tx`UPDATE public.migration_runs
      SET status = 'expired', ended_at = now(),
        summary = coalesce(summary, '{}'::jsonb)
          || jsonb_build_object('cleared_by', ${clearedBy}::text, 'cleared_at', now())
      WHERE id = ${runId} AND org_id = ${orgId} AND status = 'running'
        AND heartbeat_at < now() - ${CLEAR_AFTER}::interval
      RETURNING id`;
    return rows.length;
  });
}

/** The acquire transaction from the migration header. Returns the run id, or null on a 409. */
async function acquire(sql: postgres.Sql, orgId: string, holder: string): Promise<string | null> {
  try {
    return await sql.begin(async (tx) => {
      await tx`SELECT id FROM public.organizations WHERE id = ${orgId} FOR NO KEY UPDATE`;
      await tx`UPDATE public.migration_runs SET status = 'expired', ended_at = now()
        WHERE org_id = ${orgId} AND status = 'running'
          AND heartbeat_at < now() - ${STALE_AFTER}::interval`;
      const [row] = await tx<{ id: string }[]>`INSERT INTO public.migration_runs (org_id, kind, holder)
        VALUES (${orgId}, 'import', ${holder}) RETURNING id`;
      return row?.id ?? null;
    });
  } catch (err) {
    if (errorCode(err) === UNIQUE_VIOLATION) return null;
    throw err;
  }
}

/** A fenced write: org lock, then the run's status, in the transaction of the write it guards. */
async function fencedWrite(sql: postgres.Sql, orgId: string, runId: string): Promise<"written" | "fenced"> {
  return sql.begin(async (tx) => {
    await tx`SELECT id FROM public.organizations WHERE id = ${orgId} FOR NO KEY UPDATE`;
    const [run] = await tx<{ status: string }[]>`SELECT status FROM public.migration_runs WHERE id = ${runId}`;
    if (run?.status !== "running") return "fenced";
    await tx`UPDATE public.migration_runs SET heartbeat_at = now() WHERE id = ${runId} AND status = 'running'`;
    return "written";
  });
}

const release = (sql: Sql, runId: string, status: "done" | "failed") =>
  sql`UPDATE public.migration_runs SET status = ${status}, ended_at = now(), summary = '{"tables": 0}'::jsonb
    WHERE id = ${runId} AND status = 'running'`;

describe.skipIf(!hasDb || !requireRlsTests)("migration_runs constraints and access (integration)", () => {
  const client = postgres(databaseUrl ?? "", { max: 1 });
  const org = randomUUID();
  const codes: Record<string, string | null> = {};
  const runtime: Record<string, string | null> = {};
  const privileges: Record<string, boolean> = {};
  /** What dbAdmin's access rests on: owning the table, or bypassrls plus all four privileges. */
  let connection = { owner: false, bypassRls: false, privileges: false };
  let rlsEnabled = false;
  const asOwner: Record<string, number> = {};

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Migration runs', ${`mr-it-${org}`})`;
        const insert = (sp: postgres.TransactionSql, kind: string, year: number | null, status = "running") =>
          sp`INSERT INTO public.migration_runs (org_id, kind, year, holder, status, ended_at)
            VALUES (${org}, ${kind}, ${year}, 'it', ${status}, ${status === "running" ? null : new Date()})`;

        codes.finalizeWithoutYear = await codeOf(tx, (sp) => insert(sp, "finalize", null));
        codes.importWithYear = await codeOf(tx, (sp) => insert(sp, "import", 2046));
        codes.finalizeWithYear = await codeOf(tx, (sp) => insert(sp, "finalize", 2046, "done"));
        codes.secondRunning = await codeOf(tx, async (sp) => {
          await insert(sp, "import", null);
          await insert(sp, "finalize", 2046);
        });
        codes.runningAfterDone = await codeOf(tx, async (sp) => {
          await insert(sp, "import", null, "done");
          await insert(sp, "import", null);
        });
        codes.runningWithEndedAt = await codeOf(
          tx,
          (sp) => sp`INSERT INTO public.migration_runs (org_id, kind, holder, status, ended_at)
            VALUES (${org}, 'import', 'it', 'running', now())`,
        );
        codes.doneWithoutEndedAt = await codeOf(
          tx,
          (sp) => sp`INSERT INTO public.migration_runs (org_id, kind, holder, status)
            VALUES (${org}, 'import', 'it', 'done')`,
        );
        codes.summaryArray = await codeOf(
          tx,
          (sp) => sp`INSERT INTO public.migration_runs (org_id, kind, holder, status, ended_at, summary)
            VALUES (${org}, 'import', 'it', 'failed', now(), '[]'::jsonb)`,
        );
        codes.emptyHolder = await codeOf(
          tx,
          (sp) => sp`INSERT INTO public.migration_runs (org_id, kind, holder) VALUES (${org}, 'import', '')`,
        );

        for (const role of DENIED_ROLES) {
          for (const privilege of PRIVILEGES) {
            const [row] = await tx<{ ok: boolean }[]>`
              SELECT has_table_privilege(${role}, 'public.migration_runs', ${privilege}) AS ok`;
            privileges[`${role}:${privilege}`] = row?.ok ?? true;
          }
        }
        for (const role of ["anon", "rls_client"] as const) {
          const asRole = (statement: (sp: postgres.TransactionSql) => Promise<unknown>) =>
            codeOf(tx, async (sp) => {
              await sp.unsafe(`SET LOCAL ROLE ${role}`);
              await statement(sp);
            });
          runtime[`${role}:SELECT`] = await asRole((sp) => sp`SELECT id FROM public.migration_runs`);
          runtime[`${role}:INSERT`] = await asRole(
            (sp) => sp`INSERT INTO public.migration_runs (org_id, kind, holder) VALUES (${org}, 'import', 'x')`,
          );
          runtime[`${role}:UPDATE`] = await asRole(
            (sp) => sp`UPDATE public.migration_runs SET holder = 'x' WHERE org_id = ${org}`,
          );
          runtime[`${role}:DELETE`] = await asRole((sp) => sp`DELETE FROM public.migration_runs WHERE org_id = ${org}`);
        }

        const [owner] = await tx<{ owner: boolean; bypass: boolean; privileges: boolean; rls: boolean }[]>`
          SELECT pg_get_userbyid(c.relowner) = current_user AS owner,
            r.rolbypassrls AS bypass,
            has_table_privilege(current_user, c.oid, 'SELECT')
              AND has_table_privilege(current_user, c.oid, 'INSERT')
              AND has_table_privilege(current_user, c.oid, 'UPDATE')
              AND has_table_privilege(current_user, c.oid, 'DELETE') AS privileges,
            c.relrowsecurity AS rls
          FROM pg_class c JOIN pg_roles r ON r.rolname = current_user
          WHERE c.oid = 'public.migration_runs'::regclass`;
        connection = {
          owner: owner?.owner ?? false,
          bypassRls: owner?.bypass ?? false,
          privileges: owner?.privileges ?? false,
        };
        rlsEnabled = owner?.rls ?? false;

        const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? -1;
        const [run] = await tx<{ id: string }[]>`INSERT INTO public.migration_runs (org_id, kind, holder)
          VALUES (${org}, 'import', 'owner') RETURNING id`;
        const runId = run?.id ?? "";
        asOwner.selected = await count(tx`SELECT count(*)::int AS n FROM public.migration_runs WHERE id = ${runId}`);
        asOwner.updated = (await release(tx, runId, "done")).count;
        asOwner.deleted = (await tx`DELETE FROM public.migration_runs WHERE id = ${runId}`).count;

        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    }
  });

  afterAll(async () => {
    await client.end();
  });

  it("requires a year for a finalize and refuses one on an import", () => {
    expect(codes.finalizeWithoutYear).toBe(CHECK_VIOLATION);
    expect(codes.importWithYear).toBe(CHECK_VIOLATION);
    expect(codes.finalizeWithYear).toBeNull();
  });

  it("allows one running row per org, whatever its kind, beside any number of ended ones", () => {
    expect(codes.secondRunning).toBe(UNIQUE_VIOLATION);
    expect(codes.runningAfterDone).toBeNull();
  });

  it("sets ended_at exactly when the run is no longer running", () => {
    expect(codes.runningWithEndedAt).toBe(CHECK_VIOLATION);
    expect(codes.doneWithoutEndedAt).toBe(CHECK_VIOLATION);
  });

  it("keeps summary a JSON object and holder non-empty", () => {
    expect(codes.summaryArray).toBe(CHECK_VIOLATION);
    expect(codes.emptyHolder).toBe(CHECK_VIOLATION);
  });

  it("grants nothing to anon, authenticated, rls_client or service_role", () => {
    expect(rlsEnabled).toBe(true);
    expect(Object.entries(privileges).filter(([, ok]) => ok)).toEqual([]);
  });

  it("refuses anon and rls_client at runtime for every statement", () => {
    expect(runtime).toEqual(
      Object.fromEntries(
        (["anon", "rls_client"] as const).flatMap((role) =>
          PRIVILEGES.map((privilege) => [`${role}:${privilege}`, INSUFFICIENT_PRIVILEGE]),
        ),
      ),
    );
  });

  // Prod (2026-11-12): migration-created tables are owned by postgres, and the app connects as
  // postgres (rolbypassrls). The revokes therefore leave dbAdmin its access; this pins that reliance.
  it("leaves the connection role (dbAdmin's) owner of the table, or bypassrls with all four privileges", () => {
    expect(connection.owner || (connection.bypassRls && connection.privileges)).toBe(true);
    expect(asOwner).toEqual({ selected: 1, updated: 1, deleted: 1 });
  });
});

describe.skipIf(!hasDb || !requireRlsTests)("migration_runs lease (integration)", () => {
  const sql = postgres(databaseUrl ?? "", { max: 4, prepare: false });
  const orgs = { race: randomUUID(), stale: randomUUID(), fresh: randomUUID(), cleared: randomUUID() };
  const orgIds = Object.values(orgs);

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      for (const id of orgIds) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, 'Migration lease', ${`mr-lease-${id}`})`;
      }
    });
  });

  afterAll(async () => {
    // migration_runs rows go with their org (ON DELETE CASCADE).
    await sql`DELETE FROM public.organizations WHERE id = ANY(${orgIds}::uuid[])`;
    await sql.end();
  });

  it("lets exactly one of two concurrent acquirers win", async () => {
    const results = await Promise.all([acquire(sql, orgs.race, "a"), acquire(sql, orgs.race, "b")]);
    expect(results.filter((id) => id !== null)).toHaveLength(1);
    const [row] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM public.migration_runs
      WHERE org_id = ${orgs.race} AND status = 'running'`;
    expect(row?.n).toBe(1);
  });

  it("refuses a second acquire while the heartbeat is fresh, and allows one after release", async () => {
    const first = await acquire(sql, orgs.fresh, "a");
    expect(first).not.toBeNull();
    expect(await acquire(sql, orgs.fresh, "b")).toBeNull();
    await release(sql, first ?? "", "done");
    expect(await acquire(sql, orgs.fresh, "b")).not.toBeNull();
  });

  it("expires a run past the threshold, hands the org to the next acquirer, and fences the stale holder", async () => {
    const stale = (await acquire(sql, orgs.stale, "crashed")) ?? "";
    await sql`UPDATE public.migration_runs SET heartbeat_at = now() - ${STALE_AFTER}::interval - interval '1 minute'
      WHERE id = ${stale}`;
    const next = await acquire(sql, orgs.stale, "next");
    expect(next).not.toBeNull();

    const [old] = await sql<{ status: string; ended: boolean }[]>`SELECT status, ended_at IS NOT NULL AS ended
      FROM public.migration_runs WHERE id = ${stale}`;
    expect(old).toEqual({ status: "expired", ended: true });

    expect(await fencedWrite(sql, orgs.stale, stale)).toBe("fenced");
    expect(await fencedWrite(sql, orgs.stale, next ?? "")).toBe("written");
    // The stale holder's release in `finally` changes nothing: it is conditional on 'running'.
    expect((await release(sql, stale, "failed")).count).toBe(0);
  });

  it("clears only a run whose heartbeat stopped, records who cleared it, and frees the org at once", async () => {
    const run = (await acquire(sql, orgs.cleared, "crashed")) ?? "";
    // A live run (fresh heartbeat) is left alone.
    expect(await clearStuck(sql, orgs.cleared, run, "operator-1")).toBe(0);

    await sql`UPDATE public.migration_runs SET heartbeat_at = now() - ${CLEAR_AFTER}::interval - interval '1 second'
      WHERE id = ${run}`;
    expect(await clearStuck(sql, orgs.cleared, run, "operator-1")).toBe(1);
    // A second press changes nothing.
    expect(await clearStuck(sql, orgs.cleared, run, "operator-2")).toBe(0);

    const [row] = await sql<{ status: string; by: string; at: boolean }[]>`SELECT status,
        summary->>'cleared_by' AS by, (summary ? 'cleared_at') AS at
      FROM public.migration_runs WHERE id = ${run}`;
    expect(row).toEqual({ status: "expired", by: "operator-1", at: true });

    expect(await fencedWrite(sql, orgs.cleared, run)).toBe("fenced");
    expect(await acquire(sql, orgs.cleared, "next")).not.toBeNull();
  });
});
