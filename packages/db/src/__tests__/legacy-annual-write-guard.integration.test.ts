/**
 * playa-0i3qp.11.5.10 merge 1 — the legacy annual write guard (20261111100000) in LOG mode.
 *
 * An unflagged write to member_camp_years or camp_years succeeds and leaves one audit row; a write
 * under playaos.legacy_mirror = 'on' leaves none. An upsert logs only the row it actually wrote:
 * ON CONFLICT DO UPDATE one UPDATE, DO NOTHING nothing. A foreign-key cascade delete (profile ->
 * member_camp_years) is not logged, and the test records the depth the trigger sees to prove why.
 * An org delete never cascades into these tables: their org_id foreign keys have no ON DELETE
 * action, so the delete is refused before any child row changes.
 *
 * The audit insert runs under a 200ms lock_timeout: with the audit table locked by another
 * connection, the write still lands promptly, logs nothing, raises the WARNING, and leaves the
 * caller's lock_timeout as it was.
 *
 * Everything runs in rolled-back transactions. Runs only under `pnpm test:rls`
 * (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

interface AuditRow {
  table_name: string;
  op: string;
  org_id: string | null;
  row_key: string;
  db_user: string;
  application_name: string | null;
  trigger_depth: number;
  txid: string;
  /** logged_at > now(): stamped by clock_timestamp(), not the transaction start. */
  after_tx_start: boolean;
}

interface Observed {
  columns: string[];
  rlsEnabled: boolean;
  privileges: Record<string, boolean>;
  txid: string;
  applicationName: string;
  /** Every foreign key on or into the two tables, with confdeltype / confupdtype ('a' = NO ACTION). */
  foreignKeys: { child: string; name: string; parent: string; on_delete: string; on_update: string }[];
  /** After a failing audit insert: whether the write itself landed. */
  auditFailureRowWritten: boolean;
  /** Audit rows written by each step, in order. */
  audit: Record<string, AuditRow[]>;
  /** pg_trigger_depth() a BEFORE DELETE trigger on member_camp_years saw, per step. */
  deleteDepths: Record<string, number[]>;
  orgDeleteError: { code?: string } | null;
  /** The guard's triggers: table, name, timing and events. */
  triggers: { table: string; name: string; timing: string; events: string }[];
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

describe.skipIf(!hasDb || !requireRlsTests)("legacy annual write guard, LOG mode (integration)", () => {
  const notices: string[] = [];
  const client = postgres(databaseUrl ?? "", { max: 1, onnotice: (notice) => notices.push(String(notice.message)) });
  let seen: Observed;

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        const flag = (value: "on" | "off") => tx`SELECT set_config('playaos.legacy_mirror', ${value}, true)`;
        const auditSince = async (afterId: number) =>
          tx<AuditRow[]>`SELECT table_name, op, org_id, row_key, db_user, application_name, trigger_depth, txid::text,
                 logged_at > now() AS after_tx_start
            FROM public.legacy_annual_write_audit WHERE id > ${afterId} AND org_id = ANY(${ORGS}::uuid[]) ORDER BY id`;
        const lastAuditId = async () =>
          Number(
            (
              await tx<{ id: string }[]>`SELECT coalesce(max(id), 0)::text AS id FROM public.legacy_annual_write_audit`
            )[0]?.id,
          );
        const step = async (fn: () => Promise<unknown>) => {
          const before = await lastAuditId();
          await tx`DELETE FROM pg_temp.delete_depths`;
          await fn();
          return {
            audit: await auditSince(before),
            depths: (await tx<{ depth: number }[]>`SELECT depth FROM pg_temp.delete_depths ORDER BY seq`).map(
              (r) => r.depth,
            ),
          };
        };

        await tx`CREATE TEMP TABLE delete_depths (seq serial, depth int) ON COMMIT DROP`;
        await tx`CREATE FUNCTION pg_temp.record_delete_depth() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN INSERT INTO pg_temp.delete_depths (depth) VALUES (pg_trigger_depth()); RETURN OLD; END $$`;
        await tx`CREATE TRIGGER zz_record_delete_depth BEFORE DELETE ON public.member_camp_years
          FOR EACH ROW EXECUTE FUNCTION pg_temp.record_delete_depth()`;

        // Fixtures are seeded flagged so they leave no audit rows of their own.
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
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.deleted}, ${YEAR})`;
        await flag("off");

        const audit: Observed["audit"] = {};
        const deleteDepths: Observed["deleteDepths"] = {};
        const record = (name: string, result: { audit: AuditRow[]; depths: number[] }) => {
          audit[name] = result.audit;
          deleteDepths[name] = result.depths;
        };

        record(
          "unflaggedInsert",
          await step(
            () =>
              tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.kept}, ${YEAR})`,
          ),
        );
        // Both target the row unflaggedInsert just wrote, so ON CONFLICT resolves against it.
        record(
          "upsertExisting",
          await step(
            () => tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
              VALUES (${ids.org}, ${ids.kept}, ${YEAR}, 'attending')
              ON CONFLICT (user_id, year, org_id) DO UPDATE SET attendance_response = EXCLUDED.attendance_response`,
          ),
        );
        record(
          "doNothingExisting",
          await step(
            () => tx`INSERT INTO public.member_camp_years (org_id, user_id, year)
              VALUES (${ids.org}, ${ids.kept}, ${YEAR}) ON CONFLICT (user_id, year, org_id) DO NOTHING`,
          ),
        );
        record(
          "flaggedInsert",
          await step(async () => {
            await flag("on");
            await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.flagged}, ${YEAR})`;
            await flag("off");
          }),
        );
        record(
          "asServiceRole",
          await step(async () => {
            await tx`SET LOCAL ROLE service_role`;
            await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.asService}, ${YEAR})`;
            await tx`RESET ROLE`;
          }),
        );
        record(
          "unflaggedCampYearUpdate",
          await step(
            () => tx`UPDATE public.camp_years SET status = 'finalized' WHERE org_id = ${ids.org} AND year = ${YEAR}`,
          ),
        );
        record("profileCascade", await step(() => tx`DELETE FROM public.profiles WHERE id = ${ids.deleted}`));
        record(
          "directDelete",
          await step(
            () => tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${ids.kept}`,
          ),
        );
        record(
          "legacyRolloverWrapper",
          await step(() => tx`SELECT public.rollover_year(${ids.rolloverOrg}::uuid, ${YEAR}, ${YEAR + 1})`),
        );

        let orgDeleteError: Observed["orgDeleteError"] = null;
        const before = await lastAuditId();
        try {
          await tx.savepoint((sp) => sp`DELETE FROM public.organizations WHERE id = ${ids.campOnlyOrg}`);
        } catch (err) {
          orgDeleteError = { code: (err as { code?: string }).code };
        }
        audit.orgDelete = await auditSince(before);

        // Last, because the failing constraint locks the audit table until this transaction rolls back.
        // A CHECK that no row passes makes the audit insert fail; the write it observes must still land.
        record(
          "auditFailure",
          await step(async () => {
            await tx`ALTER TABLE public.legacy_annual_write_audit ADD CONSTRAINT zz_fail CHECK (false) NOT VALID`;
            await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${ids.org}, ${ids.flagged}, ${YEAR + 1})`;
            await tx`ALTER TABLE public.legacy_annual_write_audit DROP CONSTRAINT zz_fail`;
          }),
        );
        const [written] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
          WHERE org_id = ${ids.org} AND user_id = ${ids.flagged} AND year = ${YEAR + 1}`;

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

        const columns = (
          await tx<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'legacy_annual_write_audit' ORDER BY ordinal_position`
        ).map((r) => r.column_name);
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
        const [ctx] = await tx<{ txid: string; app: string }[]>`SELECT txid_current()::text AS txid,
          current_setting('application_name') AS app`;

        seen = {
          columns,
          rlsEnabled: rls?.on ?? false,
          privileges,
          txid: ctx?.txid ?? "",
          applicationName: ctx?.app ?? "",
          foreignKeys,
          auditFailureRowWritten: written?.n === 1,
          audit,
          deleteDepths,
          orgDeleteError,
          triggers,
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

  it("logs one audit row for an unflagged write, with the caller and no row payload", () => {
    const rows = seen.audit.unflaggedInsert ?? [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      table_name: "member_camp_years",
      op: "INSERT",
      org_id: ids.org,
      db_user: "postgres",
      application_name: seen.applicationName,
      trigger_depth: 1,
      txid: seen.txid,
      after_tx_start: true,
    });
    expect(rows[0]?.row_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen.columns).toEqual([
      "id",
      "table_name",
      "op",
      "org_id",
      "row_key",
      "db_user",
      "application_name",
      "trigger_depth",
      "txid",
      "logged_at",
    ]);
  });

  it("logs an ON CONFLICT DO UPDATE on an existing row as exactly one UPDATE, not a phantom INSERT", () => {
    expect(seen.audit.upsertExisting).toEqual([
      expect.objectContaining({ table_name: "member_camp_years", op: "UPDATE", org_id: ids.org }),
    ]);
  });

  it("logs nothing for an ON CONFLICT DO NOTHING that writes no row", () => {
    expect(seen.audit.doNothingExisting).toEqual([]);
  });

  it("logs INSERT and UPDATE after the write and DELETE before it, for cascade detection", () => {
    expect(seen.triggers).toEqual(
      ["camp_years", "member_camp_years"].flatMap((table) => [
        { table, name: "zz_legacy_annual_delete_audit", timing: "BEFORE", events: "DELETE" },
        { table, name: "zz_legacy_annual_write_audit", timing: "AFTER", events: "INSERT,UPDATE" },
      ]),
    );
  });

  it("logs nothing for a write under playaos.legacy_mirror = 'on'", () => {
    expect(seen.audit.flaggedInsert).toEqual([]);
  });

  it("records the effective role, not the SECURITY DEFINER owner", () => {
    expect(seen.audit.asServiceRole).toEqual([expect.objectContaining({ db_user: "service_role" })]);
  });

  it("keys a camp_years row by its year", () => {
    expect(seen.audit.unflaggedCampYearUpdate).toEqual([
      expect.objectContaining({ table_name: "camp_years", op: "UPDATE", org_id: ids.org, row_key: String(YEAR) }),
    ]);
  });

  it("does not log a profile delete's cascade, which runs at trigger depth 2", () => {
    expect(seen.deleteDepths.profileCascade).toEqual([2]);
    expect(seen.audit.profileCascade).toEqual([]);
  });

  it("logs a direct unflagged delete, which runs at trigger depth 1", () => {
    expect(seen.deleteDepths.directDelete).toEqual([1]);
    expect(seen.audit.directDelete).toEqual([
      expect.objectContaining({ table_name: "member_camp_years", op: "DELETE", trigger_depth: 1 }),
    ]);
  });

  it("has one RI action into these tables, the profile delete cascade, so no RI-driven UPDATE reaches the trigger", () => {
    // 'a' NO ACTION, 'c' CASCADE. A SET NULL / SET DEFAULT or ON UPDATE CASCADE here would make the
    // database rewrite rows at depth 2, which the DELETE-only early return would log.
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

  it("never breaks the write when the audit insert fails: it lands and a WARNING is raised", () => {
    expect(seen.auditFailureRowWritten).toBe(true);
    expect(seen.audit.auditFailure).toEqual([]);
    expect(notices).toContainEqual(
      expect.stringMatching(/^legacy_annual_write_audit: INSERT member_camp_years not logged/),
    );
  });

  it("refuses an org delete with a foreign-key violation, so no org cascade reaches these tables", () => {
    expect(seen.orgDeleteError).toEqual({ code: "23503" });
    expect(seen.audit.orgDelete).toEqual([]);
  });

  it("logs the unflagged legacy rollover_year wrapper, an expected audit source", () => {
    expect(seen.audit.legacyRolloverWrapper).toContainEqual(
      expect.objectContaining({
        table_name: "camp_years",
        op: "INSERT",
        org_id: ids.rolloverOrg,
        row_key: String(YEAR + 1),
      }),
    );
  });

  it("gives no client role access to the audit table or the trigger function", () => {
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
});

describe.skipIf(!hasDb || !requireRlsTests)("legacy annual write guard, locked audit table (integration)", () => {
  const lockOrg = "11510000-0000-4000-8000-000000000004";
  const lockProfile = "11510000-0001-4000-8000-000000000005";
  const notices: string[] = [];
  const writer = postgres(databaseUrl ?? "", { max: 1, onnotice: (notice) => notices.push(String(notice.message)) });
  const locker = postgres(databaseUrl ?? "", { max: 1 });
  const BATCH = 200;
  let seen: {
    elapsedMs: number;
    batchElapsedMs: number;
    written: number;
    batchWritten: number;
    lockTimeoutAfter: string;
    auditRows: number;
  };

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
        // A caller-chosen lock_timeout the trigger must neither wait on nor change.
        await tx`SET LOCAL lock_timeout = '7s'`;
        await tx`SELECT set_config('playaos.legacy_mirror', 'on', true)`;
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${lockOrg}, 'Legacy guard lock', 'legacy-guard-it-4')`;
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${lockProfile}, ${lockOrg}, ${lockProfile.slice(-12)}, 'member', 'active')`;
        await tx`SELECT set_config('playaos.legacy_mirror', 'off', true)`;

        const started = Date.now();
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year) VALUES (${lockOrg}, ${lockProfile}, ${YEAR})`;
        const elapsedMs = Date.now() - started;
        const batchStarted = Date.now();
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year)
          SELECT ${lockOrg}, ${lockProfile}, y FROM generate_series(${YEAR + 1}::int, ${YEAR + BATCH}::int) AS y`;
        const batchElapsedMs = Date.now() - batchStarted;
        const [written] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
          WHERE org_id = ${lockOrg} AND user_id = ${lockProfile} AND year = ${YEAR}`;
        const [batchWritten] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.member_camp_years
          WHERE org_id = ${lockOrg} AND user_id = ${lockProfile} AND year > ${YEAR}`;
        const [timeout] = await tx<{ value: string }[]>`SELECT current_setting('lock_timeout') AS value`;

        release();
        await holding;
        const [audit] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM public.legacy_annual_write_audit
          WHERE org_id = ${lockOrg}`;
        seen = {
          elapsedMs,
          batchElapsedMs,
          written: written?.n ?? 0,
          batchWritten: batchWritten?.n ?? 0,
          lockTimeoutAfter: timeout?.value ?? "",
          auditRows: audit?.n ?? -1,
        };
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

  it("fails the audit insert at once instead of waiting on the lock, and the write still lands", () => {
    // NOWAIT, not the caller's 7s lock_timeout and not statement_timeout.
    expect(seen.elapsedMs).toBeLessThan(2000);
    expect(seen.written).toBe(1);
    expect(seen.auditRows).toBe(0);
    expect(notices[0]).toMatch(/^legacy_annual_write_audit: INSERT member_camp_years not logged: .* \(55P03\)$/);
  });

  it("does not wait per row: an unflagged multi-row insert lands in well under 2s", () => {
    expect(seen.batchElapsedMs).toBeLessThan(2000);
    expect(seen.batchWritten).toBe(BATCH);
    expect(notices).toHaveLength(1 + BATCH);
    expect(
      notices.every((n) => /^legacy_annual_write_audit: INSERT member_camp_years not logged: .* \(55P03\)$/.test(n)),
    ).toBe(true);
  });

  it("leaves the caller's lock_timeout untouched", () => {
    expect(seen.lockTimeoutAfter).toBe("7s");
  });
});
