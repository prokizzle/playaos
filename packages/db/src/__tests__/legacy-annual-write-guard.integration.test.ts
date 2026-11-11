/**
 * playa-0i3qp.11.5.10 — the legacy annual write guard in REJECT mode (20261111200000, merge 2).
 *
 * An unflagged write to member_camp_years or camp_years raises LEGACY_ANNUAL_WRITE_REJECTED
 * (P0001) and leaves neither the row nor an audit row; a write under playaos.legacy_mirror = 'on'
 * lands. An ON CONFLICT DO NOTHING that writes no row passes, because no row trigger fires. A
 * foreign-key cascade delete (profile -> member_camp_years) passes, and the test records the depth
 * the trigger sees to prove why. An org delete never cascades into these tables: their org_id
 * foreign keys have no ON DELETE action, so the delete is refused before any child row changes.
 *
 * The legacy public.rollover_year wrapper is gone, and an unflagged rollover_year_into_event is
 * rejected whole: its camp_years insert aborts the call, clones included.
 *
 * Both rollbacks in the migration header are rehearsed: (a) the LOG-mode function from
 * 20261111100000 lets an unflagged write land and audits it; (b) dropping the four triggers under
 * a 2s lock_timeout lets it land unaudited.
 *
 * Everything runs in rolled-back transactions. Runs only under `pnpm test:rls`
 * (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__legacy_annual_write_guard_rollback__";
const YEAR = 2046;
const REJECTED = /^LEGACY_ANNUAL_WRITE_REJECTED: (INSERT|UPDATE|DELETE) on public\.(member_camp_years|camp_years) /;
const ids = {
  org: "11510000-0000-4000-8000-000000000001",
  campOnlyOrg: "11510000-0000-4000-8000-000000000002",
  rolloverOrg: "11510000-0000-4000-8000-000000000003",
  kept: "11510000-0001-4000-8000-000000000001",
  deleted: "11510000-0001-4000-8000-000000000002",
  flagged: "11510000-0001-4000-8000-000000000003",
  asService: "11510000-0001-4000-8000-000000000004",
};
const ORGS = [ids.org, ids.campOnlyOrg, ids.rolloverOrg];

/** The LOG-mode function body from merge 1: rollback (a) re-runs it as CREATE OR REPLACE. */
function logModeFunction(): string {
  const merge1 = readFileSync(
    resolve(process.cwd(), "../../supabase/migrations/20261111100000_legacy_annual_write_guard.sql"),
    "utf8",
  );
  const body = merge1.match(/CREATE FUNCTION public\.log_legacy_annual_write\(\)[\s\S]*?END \$\$;/)?.[0];
  if (!body) throw new Error("merge 1 no longer defines public.log_legacy_annual_write()");
  return body.replace("CREATE FUNCTION", "CREATE OR REPLACE FUNCTION");
}

interface Rejection {
  code?: string;
  message: string;
}

/** One write's outcome: the error it raised (null if it landed) and the delete depths it recorded. */
interface Outcome {
  error: Rejection | null;
  depths: number[];
}

interface Observed {
  outcomes: Record<string, Outcome>;
  /** Rows present after each step, where the step's write should or should not have landed. */
  rows: Record<string, number>;
  /** Audit rows for the test orgs written during the REJECT steps. */
  rejectAuditRows: number;
  rolloverWrapper: string | null;
  rlsEnabled: boolean;
  privileges: Record<string, boolean>;
  security: { definer: boolean } | null;
  /** Every foreign key on or into the two tables, with confdeltype / confupdtype ('a' = NO ACTION). */
  foreignKeys: { child: string; name: string; parent: string; on_delete: string; on_update: string }[];
  /** The guard's triggers: table, name, timing and events. */
  triggers: { table: string; name: string; timing: string; events: string }[];
  rollbackLog: { written: number; audited: { op: string; table_name: string }[] };
  rollbackDrop: { written: number; audited: number };
}

const PRIVILEGE_CHECKS = [
  ["anon", "SELECT"],
  ["anon", "INSERT"],
  ["authenticated", "SELECT"],
  ["authenticated", "INSERT"],
  ["authenticated", "UPDATE"],
  ["authenticated", "DELETE"],
  ["rls_client", "SELECT"],
  ["rls_client", "INSERT"],
  ["service_role", "SELECT"],
  ["service_role", "INSERT"],
] as const;

const asRejection = (err: unknown): Rejection => ({
  code: (err as { code?: string }).code,
  message: err instanceof Error ? err.message : String(err),
});

describe.skipIf(!hasDb || !requireRlsTests)("legacy annual write guard, REJECT mode (integration)", () => {
  const client = postgres(databaseUrl ?? "", { max: 1 });
  let seen: Observed;

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        const flag = (value: "on" | "off") => tx`SELECT set_config('playaos.legacy_mirror', ${value}, true)`;
        const count = async (query: Promise<{ n: number }[]>) => (await query)[0]?.n ?? -1;
        const auditCount = () =>
          count(tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.legacy_annual_write_audit
            WHERE org_id = ANY(${ORGS}::uuid[])`);
        /** Run a write in a savepoint, so a rejection rolls back only that write. */
        const attempt = async (fn: (sp: postgres.TransactionSql) => Promise<unknown>): Promise<Outcome> => {
          await tx`DELETE FROM pg_temp.delete_depths`;
          let error: Rejection | null = null;
          try {
            await tx.savepoint(fn);
          } catch (err) {
            error = asRejection(err);
          }
          const depths = (await tx<{ depth: number }[]>`SELECT depth FROM pg_temp.delete_depths ORDER BY seq`).map(
            (r) => r.depth,
          );
          return { error, depths };
        };
        const mcyRows = (userId: string, year = YEAR) =>
          count(tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
            WHERE org_id = ${ids.org} AND user_id = ${userId} AND year = ${year}`);

        await tx`CREATE TEMP TABLE delete_depths (seq serial, depth int) ON COMMIT DROP`;
        await tx`CREATE FUNCTION pg_temp.record_delete_depth() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN INSERT INTO pg_temp.delete_depths (depth) VALUES (pg_trigger_depth()); RETURN OLD; END $$`;
        await tx`CREATE TRIGGER zz_record_delete_depth BEFORE DELETE ON public.member_camp_years
          FOR EACH ROW EXECUTE FUNCTION pg_temp.record_delete_depth()`;

        // Fixtures are seeded flagged, or the guard would reject them.
        await flag("on");
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES
          (${ids.org}, 'Legacy guard', 'legacy-guard-it-1'),
          (${ids.campOnlyOrg}, 'Legacy guard camp only', 'legacy-guard-it-2'),
          (${ids.rolloverOrg}, 'Legacy guard rollover', 'legacy-guard-it-3')`;
        await tx`INSERT INTO public.camp_years (year, org_id, status) VALUES
          (${YEAR}, ${ids.org}, 'active'), (${YEAR}, ${ids.campOnlyOrg}, 'active'), (${YEAR}, ${ids.rolloverOrg}, 'finalized')`;
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
          (${ids.kept}, ${ids.org}, ${ids.kept.slice(-12)}, 'member', 'active'),
          (${ids.deleted}, ${ids.org}, ${ids.deleted.slice(-12)}, 'member', 'active'),
          (${ids.flagged}, ${ids.org}, ${ids.flagged.slice(-12)}, 'member', 'active'),
          (${ids.asService}, ${ids.org}, ${ids.asService.slice(-12)}, 'member', 'active')`;
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES
          (${ids.org}, ${ids.deleted}, ${YEAR}), (${ids.org}, ${ids.kept}, ${YEAR})`;
        await tx`INSERT INTO public.vendors (id, org_id, name, year)
          VALUES ('11510000-0002-4000-8000-000000000001', ${ids.rolloverOrg}, 'Guard vendor', ${YEAR})`;
        await flag("off");
        const auditBefore = await auditCount();

        const outcomes: Observed["outcomes"] = {};
        const rows: Observed["rows"] = {};

        outcomes.unflaggedInsert = await attempt(
          (sp) =>
            sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.flagged}, ${YEAR})`,
        );
        rows.unflaggedInsert = await mcyRows(ids.flagged);
        outcomes.unflaggedBatch = await attempt(
          (sp) => sp`INSERT INTO public.member_camp_years (org_id, user_id, year)
            SELECT ${ids.org}, ${ids.flagged}, y FROM generate_series(${YEAR + 1}::int, ${YEAR + 3}::int) AS y`,
        );
        rows.unflaggedBatch = await count(tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
          WHERE org_id = ${ids.org} AND user_id = ${ids.flagged} AND year > ${YEAR}`);
        // Both target the flagged-seeded row for ids.kept, so ON CONFLICT resolves against it.
        outcomes.upsertExisting = await attempt(
          (sp) => sp`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
            VALUES (${ids.org}, ${ids.kept}, ${YEAR}, 'attending')
            ON CONFLICT (user_id, year, org_id) DO UPDATE SET attendance_response = EXCLUDED.attendance_response`,
        );
        outcomes.doNothingExisting = await attempt(
          (sp) => sp`INSERT INTO public.member_camp_years (org_id, user_id, year)
            VALUES (${ids.org}, ${ids.kept}, ${YEAR}) ON CONFLICT (user_id, year, org_id) DO NOTHING`,
        );
        outcomes.flaggedInsert = await attempt(async (sp) => {
          await sp`SELECT set_config('playaos.legacy_mirror', 'on', true)`;
          await sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.flagged}, ${YEAR})`;
          await sp`SELECT set_config('playaos.legacy_mirror', 'off', true)`;
        });
        rows.flaggedInsert = await mcyRows(ids.flagged);
        outcomes.asServiceRole = await attempt(async (sp) => {
          await sp`SET LOCAL ROLE service_role`;
          await sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.asService}, ${YEAR})`;
        });
        await tx`RESET ROLE`;
        outcomes.unflaggedCampYearUpdate = await attempt(
          (sp) => sp`UPDATE public.camp_years SET status = 'finalized' WHERE org_id = ${ids.org} AND year = ${YEAR}`,
        );
        outcomes.profileCascade = await attempt((sp) => sp`DELETE FROM public.profiles WHERE id = ${ids.deleted}`);
        rows.profileCascade = await mcyRows(ids.deleted);
        outcomes.directDelete = await attempt(
          (sp) => sp`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${ids.kept}`,
        );
        rows.directDelete = await mcyRows(ids.kept);
        outcomes.unflaggedRollover = await attempt(
          (sp) => sp`SELECT public.rollover_year_into_event(${ids.rolloverOrg}::uuid, ${YEAR}, ${YEAR + 1}, NULL)`,
        );
        rows.unflaggedRolloverVendors = await count(tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.vendors
          WHERE org_id = ${ids.rolloverOrg} AND year = ${YEAR + 1}`);
        outcomes.orgDelete = await attempt((sp) => sp`DELETE FROM public.organizations WHERE id = ${ids.campOnlyOrg}`);
        const rejectAuditRows = (await auditCount()) - auditBefore;

        // Rollback (a): merge 1's LOG-mode function. The unflagged write lands and is audited.
        let rollbackLog: Observed["rollbackLog"] = { written: -1, audited: [] };
        await tx
          .savepoint(async (sp) => {
            await sp.unsafe(logModeFunction());
            await sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.asService}, ${YEAR})`;
            const audited = await sp<{ op: string; table_name: string }[]>`SELECT op, table_name
              FROM public.legacy_annual_write_audit WHERE org_id = ${ids.org} ORDER BY id`;
            rollbackLog = { written: await mcyRows(ids.asService), audited };
            throw new Error(ROLLBACK);
          })
          .catch((err) => {
            if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
          });

        // Rollback (b): drop the four triggers under a short lock_timeout. The write lands unaudited.
        let rollbackDrop: Observed["rollbackDrop"] = { written: -1, audited: -1 };
        await tx
          .savepoint(async (sp) => {
            await sp`SET LOCAL lock_timeout = '2s'`;
            for (const table of ["member_camp_years", "camp_years"]) {
              for (const trigger of ["zz_legacy_annual_write_audit", "zz_legacy_annual_delete_audit"]) {
                await sp.unsafe(`DROP TRIGGER ${trigger} ON public.${table}`);
              }
            }
            await sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.asService}, ${YEAR})`;
            rollbackDrop = { written: await mcyRows(ids.asService), audited: await auditCount() };
            throw new Error(ROLLBACK);
          })
          .catch((err) => {
            if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
          });

        const [wrapper] = await tx<{ proc: string | null }[]>`
          SELECT to_regprocedure('public.rollover_year(uuid, integer, integer)')::text AS proc`;
        const [security] = await tx<{ definer: boolean }[]>`SELECT prosecdef AS definer FROM pg_proc
          WHERE oid = 'public.log_legacy_annual_write()'::regprocedure`;
        const [rls] = await tx<{ on: boolean }[]>`SELECT relrowsecurity AS on FROM pg_class
          WHERE oid = 'public.legacy_annual_write_audit'::regclass`;
        const privileges: Record<string, boolean> = {};
        for (const [role, privilege] of PRIVILEGE_CHECKS) {
          const [row] = await tx<
            { ok: boolean }[]
          >`SELECT has_table_privilege(${role}, 'public.legacy_annual_write_audit', ${privilege}) AS ok`;
          privileges[`${role}:${privilege}`] = row?.ok ?? true;
        }
        for (const role of ["anon", "authenticated", "rls_client"]) {
          const [row] = await tx<
            { ok: boolean }[]
          >`SELECT has_function_privilege(${role}, 'public.log_legacy_annual_write()', 'EXECUTE') AS ok`;
          privileges[`${role}:EXECUTE`] = row?.ok ?? true;
        }

        const LEGACY = ["public.camp_years", "public.member_camp_years"];
        const foreignKeys = await tx<Observed["foreignKeys"]>`
          SELECT conrelid::regclass::text AS child, conname::text AS name, confrelid::regclass::text AS parent,
                 confdeltype::text AS on_delete, confupdtype::text AS on_update
            FROM pg_constraint
           WHERE contype = 'f'
             AND (conrelid = ANY(${LEGACY}::regclass[]) OR confrelid = ANY(${LEGACY}::regclass[]))
           ORDER BY 1, 2`;
        const triggers = await tx<Observed["triggers"]>`
          SELECT event_object_table::text AS table, trigger_name::text AS name, action_timing::text AS timing,
                 string_agg(event_manipulation::text, ',' ORDER BY event_manipulation) AS events
            FROM information_schema.triggers
           WHERE event_object_schema = 'public' AND trigger_name LIKE 'zz_legacy_annual_%'
           GROUP BY 1, 2, 3 ORDER BY 1, 2`;

        seen = {
          outcomes,
          rows,
          rejectAuditRows,
          rolloverWrapper: wrapper?.proc ?? null,
          rlsEnabled: rls?.on ?? false,
          privileges,
          security: security ?? null,
          foreignKeys,
          triggers,
          rollbackLog,
          rollbackDrop,
        };
        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    }
  });

  afterAll(async () => {
    await client.end();
  });

  const rejected = (name: string) => {
    const error = seen.outcomes[name]?.error;
    expect(error?.code).toBe("P0001");
    expect(error?.message).toMatch(REJECTED);
    return error?.message ?? "";
  };

  it("rejects an unflagged insert, naming the operation and table, and the row does not land", () => {
    expect(rejected("unflaggedInsert")).toMatch(/^LEGACY_ANNUAL_WRITE_REJECTED: INSERT on public\.member_camp_years /);
    expect(seen.rows.unflaggedInsert).toBe(0);
  });

  it("rejects an unflagged multi-row insert whole: no row lands", () => {
    rejected("unflaggedBatch");
    expect(seen.rows.unflaggedBatch).toBe(0);
  });

  it("rejects an ON CONFLICT DO UPDATE on an existing row as the UPDATE it writes", () => {
    expect(rejected("upsertExisting")).toMatch(/^LEGACY_ANNUAL_WRITE_REJECTED: UPDATE on public\.member_camp_years /);
  });

  it("lets an ON CONFLICT DO NOTHING that writes no row through", () => {
    expect(seen.outcomes.doNothingExisting?.error).toBeNull();
  });

  it("lets a write under playaos.legacy_mirror = 'on' land", () => {
    expect(seen.outcomes.flaggedInsert?.error).toBeNull();
    expect(seen.rows.flaggedInsert).toBe(1);
  });

  it("rejects service_role too: no role is exempt, only the flag", () => {
    rejected("asServiceRole");
  });

  it("rejects an unflagged camp_years update", () => {
    expect(rejected("unflaggedCampYearUpdate")).toMatch(/^LEGACY_ANNUAL_WRITE_REJECTED: UPDATE on public\.camp_years /);
  });

  it("lets a profile delete's cascade through, which runs at trigger depth 2", () => {
    expect(seen.outcomes.profileCascade).toEqual({ error: null, depths: [2] });
    expect(seen.rows.profileCascade).toBe(0);
  });

  it("rejects a direct unflagged delete, and the row stays", () => {
    expect(rejected("directDelete")).toMatch(/^LEGACY_ANNUAL_WRITE_REJECTED: DELETE on public\.member_camp_years /);
    expect(seen.rows.directDelete).toBe(1);
  });

  it("drops the legacy rollover_year wrapper", () => {
    expect(seen.rolloverWrapper).toBeNull();
  });

  it("rejects an unflagged rollover_year_into_event whole: its clones roll back with the camp year", () => {
    expect(rejected("unflaggedRollover")).toMatch(/^LEGACY_ANNUAL_WRITE_REJECTED: INSERT on public\.camp_years /);
    expect(seen.rows.unflaggedRolloverVendors).toBe(0);
  });

  it("refuses an org delete with a foreign-key violation, so no org cascade reaches these tables", () => {
    expect(seen.outcomes.orgDelete?.error?.code).toBe("23503");
  });

  it("writes no audit row on any path", () => {
    expect(seen.rejectAuditRows).toBe(0);
  });

  it("keeps the four triggers: INSERT and UPDATE after the write, DELETE before it", () => {
    expect(seen.triggers).toEqual(
      ["camp_years", "member_camp_years"].flatMap((table) => [
        { table, name: "zz_legacy_annual_delete_audit", timing: "BEFORE", events: "DELETE" },
        { table, name: "zz_legacy_annual_write_audit", timing: "AFTER", events: "INSERT,UPDATE" },
      ]),
    );
  });

  it("has one RI action into these tables, the profile delete cascade, so no RI-driven UPDATE reaches the trigger", () => {
    // 'a' NO ACTION, 'c' CASCADE. A SET NULL / SET DEFAULT or ON UPDATE CASCADE here would make the
    // database rewrite rows at depth 2, which the DELETE-only cascade skip would reject.
    expect(seen.foreignKeys).toEqual([
      {
        child: "camp_years",
        name: "camp_years_org_id_organizations_id_fk",
        parent: "organizations",
        on_delete: "a",
        on_update: "a",
      },
      {
        child: "camp_years",
        name: "camp_years_rolled_from_year_fkey",
        parent: "camp_years",
        on_delete: "a",
        on_update: "a",
      },
      {
        child: "member_camp_years",
        name: "member_camp_years_org_id_organizations_id_fk",
        parent: "organizations",
        on_delete: "a",
        on_update: "a",
      },
      {
        child: "member_camp_years",
        name: "member_camp_years_user_id_fkey",
        parent: "profiles",
        on_delete: "c",
        on_update: "a",
      },
    ]);
  });

  it("runs the guard as the caller, and gives no client role the audit table or the function", () => {
    expect(seen.security).toEqual({ definer: false });
    expect(seen.rlsEnabled).toBe(true);
    expect(seen.privileges).toEqual({
      "anon:SELECT": false,
      "anon:INSERT": false,
      "authenticated:SELECT": false,
      "authenticated:INSERT": false,
      "authenticated:UPDATE": false,
      "authenticated:DELETE": false,
      "rls_client:SELECT": false,
      "rls_client:INSERT": false,
      "service_role:SELECT": true,
      "service_role:INSERT": false,
      "anon:EXECUTE": false,
      "authenticated:EXECUTE": false,
      "rls_client:EXECUTE": false,
    });
  });

  it("rollback (a): merge 1's LOG function lets an unflagged write land and audits it", () => {
    expect(seen.rollbackLog).toEqual({
      written: 1,
      audited: [{ op: "INSERT", table_name: "member_camp_years" }],
    });
  });

  it("rollback (b): dropping the triggers under lock_timeout lets an unflagged write land unaudited", () => {
    expect(seen.rollbackDrop).toEqual({ written: 1, audited: 0 });
  });
});

describe.skipIf(!hasDb || !requireRlsTests)("legacy annual write guard, locked audit table (integration)", () => {
  const lockOrg = "11510000-0000-4000-8000-000000000004";
  const lockProfile = "11510000-0001-4000-8000-000000000005";
  const writer = postgres(databaseUrl ?? "", { max: 1 });
  const locker = postgres(databaseUrl ?? "", { max: 1 });
  let seen: { elapsedMs: number; rejection: Rejection | null; flaggedWritten: number; lockTimeoutAfter: string };

  beforeAll(async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let signalLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const holding = locker.begin(async (tx) => {
      await tx`LOCK TABLE public.legacy_annual_write_audit IN ACCESS EXCLUSIVE MODE`;
      signalLocked();
      await held;
    });
    try {
      await locked;
      await writer.begin(async (tx) => {
        // A caller-chosen lock_timeout the reject path must neither wait on nor change.
        await tx`SET LOCAL lock_timeout = '7s'`;
        await tx`SELECT set_config('playaos.legacy_mirror', 'on', true)`;
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${lockOrg}, 'Legacy guard lock', 'legacy-guard-it-4')`;
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${lockProfile}, ${lockOrg}, ${lockProfile.slice(-12)}, 'member', 'active')`;
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${lockOrg}, ${lockProfile}, ${YEAR})`;
        await tx`SELECT set_config('playaos.legacy_mirror', 'off', true)`;

        const started = Date.now();
        let rejection: Rejection | null = null;
        try {
          await tx.savepoint(
            (sp) =>
              sp`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${lockOrg}, ${lockProfile}, ${YEAR + 1})`,
          );
        } catch (err) {
          rejection = asRejection(err);
        }
        const elapsedMs = Date.now() - started;
        const [flagged] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
          WHERE org_id = ${lockOrg} AND user_id = ${lockProfile} AND year = ${YEAR}`;
        const [timeout] = await tx<{ value: string }[]>`SELECT current_setting('lock_timeout') AS value`;
        seen = { elapsedMs, rejection, flaggedWritten: flagged?.n ?? 0, lockTimeoutAfter: timeout?.value ?? "" };
        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    } finally {
      release();
      await holding;
    }
  });

  afterAll(async () => {
    await Promise.all([writer.end(), locker.end()]);
  });

  it("rejects at once without touching the locked audit table, and a flagged write still lands", () => {
    // The reject path takes no audit lock, so it neither waits out the caller's 7s nor fails with 55P03.
    expect(seen.elapsedMs).toBeLessThan(2000);
    expect(seen.rejection?.code).toBe("P0001");
    expect(seen.rejection?.message).toMatch(REJECTED);
    expect(seen.flaggedWritten).toBe(1);
  });

  it("leaves the caller's lock_timeout untouched", () => {
    expect(seen.lockTimeoutAfter).toBe("7s");
  });
});
