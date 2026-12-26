/**
 * Integration test: browser roles hold no privilege that RLS cannot gate (playa-0i3qp.11.114).
 *
 * Supabase's default privileges grant ALL on every new public table and sequence to `anon` and
 * `authenticated`. RLS filters only SELECT, INSERT, UPDATE and DELETE on tables. TRUNCATE,
 * REFERENCES and TRIGGER on a table, and every privilege on a sequence, are decided by the grant
 * alone. `rls_client` inherits both browser roles, so it is checked too.
 *
 * WHY RUNTIME: the grants come from default privileges, not from statements a reader can find in
 * a migration. A table created by any role other than `postgres` does not get the revoked default,
 * and this matrix is what catches it. Relations owned by an extension (hypopg views) are excluded:
 * the migration role cannot change their grants.
 *
 * Run via `pnpm test:rls`.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { buildRlsToken, createRlsClient } from "../rls";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const hasDb = !!process.env.DATABASE_URL;
const hasRls = !!process.env.DATABASE_URL_RLS;

const ROLES_SQL = sql`(VALUES ('anon'), ('authenticated'), ('rls_client')) AS r(role_name)`;
const NOT_EXTENSION_OWNED = sql`NOT EXISTS (
  SELECT 1 FROM pg_depend d
  WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
)`;

/** Rolls the probe back, so a test of grants never leaves a table behind. */
const ROLLBACK = "__11114_rollback__";

interface Leak {
  relation: string;
  role_name: string;
}

async function tableLeaks(): Promise<string[]> {
  const rows = await dbAdmin.execute<Leak & Record<string, unknown>>(sql`
    SELECT c.relname AS relation, r.role_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN ${ROLES_SQL}
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND ${NOT_EXTENSION_OWNED}
      AND has_table_privilege(r.role_name, c.oid, 'TRUNCATE, REFERENCES, TRIGGER')
    ORDER BY 1, 2`);
  return rows.map((row) => `${row.relation}:${row.role_name}`);
}

async function sequenceLeaks(): Promise<string[]> {
  const rows = await dbAdmin.execute<Leak & Record<string, unknown>>(sql`
    SELECT c.relname AS relation, r.role_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN ${ROLES_SQL}
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
      AND ${NOT_EXTENSION_OWNED}
      AND has_sequence_privilege(r.role_name, c.oid, 'USAGE, SELECT, UPDATE')
    ORDER BY 1, 2`);
  return rows.map((row) => `${row.relation}:${row.role_name}`);
}

async function defaultAclLeaks(objectType: "r" | "S", privileges: readonly string[]): Promise<string[]> {
  const rows = await dbAdmin.execute<{ grantee: string; privilege_type: string } & Record<string, unknown>>(sql`
    SELECT grantee.rolname AS grantee, acl.privilege_type
    FROM pg_default_acl da
    JOIN pg_namespace n ON n.oid = da.defaclnamespace
    CROSS JOIN LATERAL aclexplode(da.defaclacl) AS acl
    JOIN pg_roles grantee ON grantee.oid = acl.grantee
    WHERE n.nspname = 'public'
      AND da.defaclobjtype = ${objectType}
      AND da.defaclrole = 'postgres'::regrole
      AND grantee.rolname IN ('anon', 'authenticated')
    ORDER BY 1, 2`);
  return rows
    .filter((row) => privileges.includes(row.privilege_type))
    .map((row) => `${row.grantee}:${row.privilege_type}`);
}

/** Creates a table and a sequence as postgres, reads their grants, then rolls back. */
async function freshObjectGrants(): Promise<{ table: string[]; sequence: string[] }> {
  let result: { table: string[]; sequence: string[] } = { table: [], sequence: [] };
  try {
    await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql.raw("SET LOCAL ROLE postgres"));
      await tx.execute(sql.raw("CREATE TABLE public.__11114_probe (id int)"));
      await tx.execute(sql.raw("CREATE SEQUENCE public.__11114_probe_seq"));
      const table = await tx.execute<{ role_name: string } & Record<string, unknown>>(sql`
        SELECT r.role_name FROM ${ROLES_SQL}
        WHERE has_table_privilege(r.role_name, 'public.__11114_probe', 'TRUNCATE, REFERENCES, TRIGGER')`);
      const sequence = await tx.execute<{ role_name: string } & Record<string, unknown>>(sql`
        SELECT r.role_name FROM ${ROLES_SQL}
        WHERE has_sequence_privilege(r.role_name, 'public.__11114_probe_seq', 'USAGE, SELECT, UPDATE')`);
      result = { table: table.map((row) => row.role_name), sequence: sequence.map((row) => row.role_name) };
      throw new Error(ROLLBACK);
    });
  } catch (error) {
    if (!(error instanceof Error && error.message === ROLLBACK)) throw error;
  }
  return result;
}

/** A tier's table list, read from its migration so the test and the migration cannot drift. */
const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations");
const TIER_A_SUFFIX = "_revoke_browser_writes_tier_a.sql";
const TIER_B_SUFFIX = "_revoke_browser_writes_tier_b.sql";
const TIER_C_SUFFIX = "_revoke_browser_privileges_tier_c.sql";

interface TierRow {
  table: string;
  anonSelect: boolean;
  authSelect: boolean;
  /** Set when browser roles read through column grants; table-level SELECT is then absent. */
  selectColumns?: string[];
}

const TIER_C_ROW =
  /^\s*\('([a-z_]+)', (true|false), (true|false), (?:NULL::text\[\]|ARRAY\[[^\]]*\]),\s*(NULL::text\[\]|ARRAY\[([^\]]*)\])\)/gm;

/**
 * Tier A rows are `('table', keep_select, 'policy')`, Tier B rows `('table', ARRAY[...])` (all keep
 * authenticated SELECT), and Tier C rows `('table', anon_select, auth_select, ...)`.
 */
function tierTables(suffix: string): TierRow[] {
  const [file] = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(suffix));
  if (!file) throw new Error(`no migration ending in ${suffix}`);
  const text = readFileSync(resolve(MIGRATIONS_DIR, file), "utf8");
  if (suffix === TIER_C_SUFFIX) {
    return [...text.matchAll(TIER_C_ROW)].map((match) => ({
      table: match[1] ?? "",
      anonSelect: match[2] === "true",
      authSelect: match[3] === "true",
      selectColumns: match[5] === undefined ? undefined : [...match[5].matchAll(/'([a-z_]+)'/g)].map((c) => c[1] ?? ""),
    }));
  }
  return [...text.matchAll(/^\s*\('([a-z_]+)', (true|false|ARRAY\[)/gm)].map((match) => ({
    table: match[1] ?? "",
    anonSelect: false,
    authSelect: match[2] !== "false",
  }));
}

/**
 * Tables a tier migration lists that a later migration dropped. The tier files are history and
 * still name them, so the counts above stay as written; the privilege check skips them.
 */
const DROPPED_TABLES = new Set([
  // 20261225190000_drop_plan_stripe_schema.sql (ADR-138): the per-org rate limiter.
  "rate_limits",
]);

async function tierLeaks(tables: TierRow[]): Promise<string[]> {
  const leaks: string[] = [];
  for (const { table, anonSelect, authSelect, selectColumns } of tables) {
    if (DROPPED_TABLES.has(table)) continue;
    const rel = `public.${table}`;
    const [row] = await dbAdmin.execute<
      {
        anon_write: boolean;
        auth_write: boolean;
        rls_write: boolean;
        anon_select: boolean;
        auth_select: boolean;
        rls_select: boolean;
      } & Record<string, unknown>
    >(sql`
      SELECT
        has_table_privilege('anon', ${rel}::regclass, 'INSERT, UPDATE, DELETE') AS anon_write,
        has_table_privilege('authenticated', ${rel}::regclass, 'INSERT, UPDATE, DELETE') AS auth_write,
        has_table_privilege('rls_client', ${rel}::regclass, 'INSERT, UPDATE, DELETE') AS rls_write,
        has_table_privilege('anon', ${rel}::regclass, 'SELECT') AS anon_select,
        has_table_privilege('authenticated', ${rel}::regclass, 'SELECT') AS auth_select,
        has_table_privilege('rls_client', ${rel}::regclass, 'SELECT') AS rls_select`);
    if (!row) throw new Error(`no privilege row for ${table}`);
    if (row.anon_write) leaks.push(`${table}:anon-write`);
    if (row.auth_write) leaks.push(`${table}:authenticated-write`);
    if (row.rls_write) leaks.push(`${table}:rls_client-write`);
    if (row.anon_select !== anonSelect) leaks.push(`${table}:anon-select=${row.anon_select}`);
    if (row.auth_select !== authSelect) leaks.push(`${table}:authenticated-select=${row.auth_select}`);
    if (row.rls_select !== (anonSelect || authSelect)) leaks.push(`${table}:rls_client-select=${row.rls_select}`);
    for (const [role, columns] of Object.entries(await readableColumns(table))) {
      const expected = [...(selectColumns ?? [])].sort();
      if (columns.join(",") !== expected.join(",")) leaks.push(`${table}:${role}-columns=${columns.join(",")}`);
    }
  }
  return leaks;
}

/** Rows are `('table', anon_privs, auth_privs, select_columns)`, privileges as letters from SIUD. */
const WRITE_POLICY_SUFFIX = "_revoke_browser_privileges_write_policy_tables.sql";
const WRITE_POLICY_ROW = /^\s*\('([a-z_]+)', '([SIUD]*)', '([SIUD]*)',\s*(NULL::text\[\]|ARRAY\[([^\]]*)\])\)/gm;
const PRIVILEGE_LETTERS = { S: "SELECT", I: "INSERT", U: "UPDATE", D: "DELETE" } as const;

interface WritePolicyRow {
  table: string;
  anonPrivs: string;
  authPrivs: string;
  selectColumns?: string[];
}

/**
 * Rows a later migration changed. The merged write-policy migration is never edited, so its row
 * is overridden here. packing_catalog_votes lost every browser write with both of its policies
 * (`*_drop_packing_catalog_votes_browser_writes.sql`, playa-0i3qp.11.116). The four payment and
 * application tables kept SELECT only after `*_supa01_02_org_claim_grants.sql` (SUPA-01).
 */
const SUPERSEDED_WRITE_POLICY_ROWS: Partial<Record<string, Pick<WritePolicyRow, "anonPrivs" | "authPrivs">>> = {
  packing_catalog_votes: { anonPrivs: "", authPrivs: "" },
  applications: { anonPrivs: "", authPrivs: "S" },
  dues_collections: { anonPrivs: "", authPrivs: "S" },
  dues_payments: { anonPrivs: "", authPrivs: "S" },
  payments: { anonPrivs: "", authPrivs: "S" },
};

function writePolicyTables(): WritePolicyRow[] {
  const [file] = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(WRITE_POLICY_SUFFIX));
  if (!file) throw new Error(`no migration ending in ${WRITE_POLICY_SUFFIX}`);
  const text = readFileSync(resolve(MIGRATIONS_DIR, file), "utf8");
  return [...text.matchAll(WRITE_POLICY_ROW)].map((match) => {
    const table = match[1] ?? "";
    return {
      table,
      anonPrivs: match[2] ?? "",
      authPrivs: match[3] ?? "",
      selectColumns: match[5] === undefined ? undefined : [...match[5].matchAll(/'([a-z_]+)'/g)].map((c) => c[1] ?? ""),
      ...SUPERSEDED_WRITE_POLICY_ROWS[table],
    };
  });
}

/**
 * Each `table:role:command` where a browser role holds INSERT, UPDATE or DELETE on a write-policy
 * table without a SELECT or ALL policy that applies to it. SELECT policies filter only a write that
 * reads columns (WHERE, RETURNING, ON CONFLICT DO UPDATE); an unfiltered UPDATE or DELETE passes on
 * its own command's policy alone, which the packing_catalog_votes probe below shows.
 */
async function writesWithoutSelectPolicy(tables: string[]): Promise<string[]> {
  const rows = await dbAdmin.execute<{ offender: string } & Record<string, unknown>>(sql`
    SELECT format('%s:%s:%s', t.table_name, r.role_name, cmd.command) AS offender
    FROM unnest(string_to_array(${tables.join(",")}, ',')) AS t(table_name)
    CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
    CROSS JOIN (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) AS cmd(command)
    WHERE has_table_privilege(r.role_name, format('public.%I', t.table_name), cmd.command)
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = t.table_name AND p.cmd IN ('SELECT', 'ALL')
          AND (r.role_name = ANY (p.roles) OR 'public' = ANY (p.roles))
      )
    ORDER BY 1`);
  return rows.map((row) => row.offender);
}

/** Each role holds exactly its letters at table level (rls_client the union) and exactly selectColumns. */
async function writePolicyLeaks(tables: WritePolicyRow[]): Promise<string[]> {
  const leaks: string[] = [];
  for (const { table, anonPrivs, authPrivs, selectColumns } of tables) {
    const targets: Record<string, string> = {
      anon: anonPrivs,
      authenticated: authPrivs,
      rls_client: `${anonPrivs}${authPrivs}`,
    };
    for (const [role, letters] of Object.entries(targets)) {
      for (const [letter, privilege] of Object.entries(PRIVILEGE_LETTERS)) {
        const [row] = await dbAdmin.execute<{ held: boolean } & Record<string, unknown>>(sql`
          SELECT has_table_privilege(${role}, ${`public.${table}`}::regclass, ${privilege}) AS held`);
        if (row?.held !== letters.includes(letter)) leaks.push(`${table}:${role}-${privilege}=${row?.held}`);
      }
    }
    for (const [role, columns] of Object.entries(await readableColumns(table))) {
      const expected = [...(selectColumns ?? [])].sort();
      if (columns.join(",") !== expected.join(",")) leaks.push(`${table}:${role}-columns=${columns.join(",")}`);
    }
  }
  return leaks;
}

/**
 * Columns each browser role can SELECT through column grants alone. With table-level SELECT every
 * column is readable, so only rows without it are counted; an empty list means no column ACL.
 */
async function readableColumns(table: string): Promise<Record<string, string[]>> {
  const rows = await dbAdmin.execute<{ role_name: string; columns: string[] | null } & Record<string, unknown>>(sql`
    SELECT r.role_name,
      (SELECT array_agg(a.attname::text ORDER BY a.attname::text COLLATE "C")
       FROM pg_attribute a
       WHERE a.attrelid = ${`public.${table}`}::regclass AND a.attnum > 0 AND NOT a.attisdropped
         AND NOT has_table_privilege(r.role_name, a.attrelid, 'SELECT')
         AND has_column_privilege(r.role_name, a.attrelid, a.attnum, 'SELECT')) AS columns
    FROM ${ROLES_SQL}`);
  return Object.fromEntries(rows.map((row) => [row.role_name, row.columns ?? []]));
}

describe.skipIf(!hasDb)("browser roles hold no privilege outside RLS (playa-0i3qp.11.114)", () => {
  it("no public relation grants TRUNCATE, REFERENCES or TRIGGER to anon, authenticated or rls_client", async () => {
    expect(await tableLeaks()).toEqual([]);
  });

  it("no public sequence grants USAGE, SELECT or UPDATE to anon, authenticated or rls_client", async () => {
    expect(await sequenceLeaks()).toEqual([]);
  });

  it("postgres's default privileges no longer grant those to anon or authenticated", async () => {
    expect(await defaultAclLeaks("r", ["TRUNCATE", "REFERENCES", "TRIGGER"])).toEqual([]);
    expect(await defaultAclLeaks("S", ["USAGE", "SELECT", "UPDATE"])).toEqual([]);
  });

  it("a table and a sequence created as postgres start without them", async () => {
    expect(await freshObjectGrants()).toEqual({ table: [], sequence: [] });
  });

  it("Tier A tables grant browser roles only the SELECT their policy filters", async () => {
    const tables = tierTables(TIER_A_SUFFIX);
    expect(tables).toHaveLength(46);
    expect(await tierLeaks(tables)).toEqual([]);
  });

  it("Tier B tables grant browser roles only the SELECT their policies filter", async () => {
    const tables = tierTables(TIER_B_SUFFIX);
    expect(tables).toHaveLength(38);
    expect(tables.every(({ anonSelect, authSelect }) => !anonSelect && authSelect)).toBe(true);
    expect(await tierLeaks(tables)).toEqual([]);
  });

  it("Tier C tables match their browser-role target exactly", async () => {
    const tables = tierTables(TIER_C_SUFFIX);
    expect(tables).toHaveLength(63);
    expect(tables.filter(({ anonSelect }) => anonSelect).map(({ table }) => table)).toEqual([
      "packing_template_items",
      "page_blocks",
    ]);
    expect(tables.filter(({ selectColumns }) => selectColumns).map(({ table }) => table)).toEqual([
      "bm_art",
      "bm_camps",
      "bm_events",
      "bm_occurrences",
    ]);
    expect(await tierLeaks(tables)).toEqual([]);
  });

  it("write-policy tables grant each browser role exactly the commands its policies back", async () => {
    const tables = writePolicyTables();
    expect(tables).toHaveLength(32);
    expect(tables.filter(({ selectColumns }) => selectColumns).map(({ table }) => table)).toEqual(["listings"]);
    expect(await writePolicyLeaks(tables)).toEqual([]);
  });

  it("no browser role holds a write on a write-policy table without a SELECT policy", async () => {
    // UPDATE and DELETE match rows through SELECT policies only when they read columns, so an
    // unfiltered UPDATE passes on its UPDATE policy's USING alone. No table may hold a browser write
    // without a SELECT policy (playa-0i3qp.11.116 removed the last, on packing_catalog_votes).
    const tables = writePolicyTables().map(({ table }) => table);
    expect(await writesWithoutSelectPolicy(tables)).toEqual([]);
  });
});

/**
 * Browser roles cannot write packing_catalog_votes at all. Before playa-0i3qp.11.116 an
 * authenticated session could insert its own vote and flip every vote it owned with an unfiltered
 * UPDATE, both without moving packing_catalog_items.vote_score. Rolled back so no row is left.
 */
describe.skipIf(!hasDb)("packing_catalog_votes refuses every browser write (playa-0i3qp.11.116)", () => {
  it("refuses an unfiltered UPDATE of the caller's own vote and every INSERT", async () => {
    const voter = randomUUID();
    const other = randomUUID();
    const votedItem = randomUUID();
    const freshItem = randomUUID();
    const refusal = async (
      tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0],
      statement: ReturnType<typeof sql>,
    ) => {
      try {
        await tx.transaction(async (sp) => {
          await sp.execute(statement);
        });
        return "allowed";
      } catch (error) {
        const code = (error as { cause?: { code?: string } }).cause?.code;
        return code ?? "unknown";
      }
    };
    let outcome: Record<string, unknown> = {};
    try {
      await dbAdmin.transaction(async (tx) => {
        // sync_global_account_from_auth_user provisions the matching global_accounts rows.
        await tx.execute(sql`INSERT INTO auth.users (id, email) VALUES
          (${voter}, ${`votes-${voter}@grants.invalid`}), (${other}, ${`votes-${other}@grants.invalid`})`);
        await tx.execute(sql`INSERT INTO packing_catalog_items (id, submitter_id, name, category)
          VALUES (${votedItem}, ${voter}, '11.116 probe', 'gear'), (${freshItem}, ${voter}, '11.116 probe 2', 'gear')`);
        // The voter's existing +1, written the way voteOnCatalogItem writes it (privileged role).
        await tx.execute(sql`INSERT INTO packing_catalog_votes (catalog_item_id, supabase_user_id, value)
          VALUES (${votedItem}, ${voter}, 1)`);

        await tx.execute(sql.raw("SET LOCAL ROLE authenticated"));
        await tx.execute(
          sql`SELECT set_config('request.jwt.claims', ${JSON.stringify({ sub: voter, role: "authenticated" })}, true)`,
        );
        outcome = {
          // No WHERE, so no SELECT policy applies: before the migration this flipped the vote.
          unfilteredUpdate: await refusal(tx, sql`UPDATE packing_catalog_votes SET value = -1`),
          plainInsert: await refusal(
            tx,
            sql`INSERT INTO packing_catalog_votes (catalog_item_id, supabase_user_id, value) VALUES (${freshItem}, ${voter}, 1)`,
          ),
          otherAccount: await refusal(
            tx,
            sql`INSERT INTO packing_catalog_votes (catalog_item_id, supabase_user_id, value) VALUES (${freshItem}, ${other}, 1)`,
          ),
        };
        await tx.execute(sql.raw("RESET ROLE"));
        const [seeded] = await tx.execute<{ value: number }>(sql`
          SELECT value FROM packing_catalog_votes WHERE catalog_item_id = ${votedItem} AND supabase_user_id = ${voter}`);
        const [fresh] = await tx.execute<{ votes: number }>(sql`
          SELECT count(*)::int AS votes FROM packing_catalog_votes WHERE catalog_item_id = ${freshItem}`);
        outcome = { ...outcome, seededVote: seeded?.value, browserInserted: fresh?.votes };
        throw new Error(ROLLBACK);
      });
    } catch (error) {
      if (!(error instanceof Error && error.message === ROLLBACK)) throw error;
    }
    expect(outcome).toEqual({
      unfilteredUpdate: "42501",
      plainInsert: "42501",
      otherAccount: "42501",
      seededVote: 1,
      browserInserted: 0,
    });
  });
});

/**
 * The SELECT Tier A keeps is the one that matters: an rls_client session (dbRls) still reads its own
 * org's fee_tiers rows through fee_tiers_select_org, and another org's session reads none.
 */
describe.skipIf(!hasRls)("Tier A keeps the policy-filtered read for dbRls (playa-0i3qp.11.114)", () => {
  const supabaseUserId = randomUUID();
  const suffix = randomUUID().slice(0, 8);
  let orgId = "";
  let otherOrgId = "";
  let tierId = "";

  beforeAll(async () => {
    const [org] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('11.114 Tier A read', ${`tier-a-read-${suffix}`}) RETURNING id`);
    const [other] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('11.114 Tier A other', ${`tier-a-other-${suffix}`}) RETURNING id`);
    if (!org || !other) throw new Error("org seed failed");
    orgId = org.id;
    otherOrgId = other.id;
    const [tier] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO fee_tiers (org_id, name, display_name, amount, year)
      VALUES (${orgId}, ${`tier-a-${suffix}`}, 'Tier A read', 100, 2026) RETURNING id`);
    if (!tier) throw new Error("fee_tiers seed failed");
    tierId = tier.id;
  });

  afterAll(async () => {
    if (tierId) await dbAdmin.execute(sql`DELETE FROM fee_tiers WHERE id = ${tierId}`);
    if (orgId || otherOrgId) {
      await dbAdmin.execute(sql`DELETE FROM organizations WHERE id IN (${orgId}, ${otherOrgId})`);
    }
  });

  it("returns the caller's org rows and nothing from another org", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    const read = (org: string) =>
      rls.rls(buildRlsToken({ supabaseUserId, orgId: org }), (tx) =>
        tx.execute<{ id: string }>(sql`SELECT id FROM fee_tiers WHERE id = ${tierId}`),
      );

    expect((await read(orgId)).map((row) => row.id)).toEqual([tierId]);
    expect(await read(otherOrgId)).toEqual([]);
  });
});

/**
 * The SELECT Tier B keeps is the one that matters: an rls_client session (dbRls) still reads its own
 * org's shifts through shifts_select_org, and another org's session reads none.
 */
describe.skipIf(!hasRls)("Tier B keeps the policy-filtered read for dbRls (playa-0i3qp.11.114)", () => {
  const supabaseUserId = randomUUID();
  const suffix = randomUUID().slice(0, 8);
  let orgId = "";
  let otherOrgId = "";
  let shiftTypeId = "";
  let shiftId = "";

  beforeAll(async () => {
    const [org] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('11.114 Tier B read', ${`tier-b-read-${suffix}`}) RETURNING id`);
    const [other] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('11.114 Tier B other', ${`tier-b-other-${suffix}`}) RETURNING id`);
    if (!org || !other) throw new Error("org seed failed");
    orgId = org.id;
    otherOrgId = other.id;
    const [shiftType] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shift_types (org_id, name) VALUES (${orgId}, ${`tier-b-${suffix}`}) RETURNING id`);
    if (!shiftType) throw new Error("shift_types seed failed");
    shiftTypeId = shiftType.id;
    const [shift] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shifts (org_id, shift_type_id, shift_date, year)
      VALUES (${orgId}, ${shiftTypeId}, '2026-08-30', 2026) RETURNING id`);
    if (!shift) throw new Error("shifts seed failed");
    shiftId = shift.id;
  });

  afterAll(async () => {
    if (shiftId) await dbAdmin.execute(sql`DELETE FROM shifts WHERE id = ${shiftId}`);
    if (shiftTypeId) await dbAdmin.execute(sql`DELETE FROM shift_types WHERE id = ${shiftTypeId}`);
    if (orgId || otherOrgId) {
      await dbAdmin.execute(sql`DELETE FROM organizations WHERE id IN (${orgId}, ${otherOrgId})`);
    }
  });

  it("returns the caller's org rows and nothing from another org", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    const read = (org: string) =>
      rls.rls(buildRlsToken({ supabaseUserId, orgId: org }), (tx) =>
        tx.execute<{ id: string }>(sql`SELECT id FROM shifts WHERE id = ${shiftId}`),
      );

    expect((await read(orgId)).map((row) => row.id)).toEqual([shiftId]);
    expect(await read(otherOrgId)).toEqual([]);
  });
});

/**
 * The bm_* directory tables are read through column grants that withhold upstream contact fields
 * (20260731000000). A table-level REVOKE SELECT would strip those grants, so Tier C must leave them:
 * an rls_client session reads a granted column and is refused the withheld one.
 */
describe.skipIf(!hasRls)("Tier C keeps the bm_* column reads and withholds contact fields (playa-0i3qp.11.114)", () => {
  const token = buildRlsToken({ supabaseUserId: randomUUID(), orgId: randomUUID() });

  it("reads a granted bm_camps column", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    await expect(
      rls.rls(token, (tx) => tx.execute(sql`SELECT uid, name FROM bm_camps LIMIT 1`)),
    ).resolves.toBeDefined();
  });

  it("is refused bm_camps.contact_email", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    // drizzle wraps the driver error; the Postgres code lives on `cause`.
    await expect(
      rls.rls(token, (tx) => tx.execute(sql`SELECT contact_email FROM bm_camps LIMIT 1`)),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});

/**
 * listings is read through column grants that withhold reply_email (20260731200000). The
 * write-policy pass revokes table-level privileges per command, never column SELECT: an rls_client
 * session still reads a granted column and is refused the withheld one.
 */
describe.skipIf(!hasRls)("write-policy pass keeps the listings column reads (playa-0i3qp.11.114)", () => {
  const token = buildRlsToken({ supabaseUserId: randomUUID(), orgId: randomUUID() });

  it("reads granted listings columns", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    await expect(
      rls.rls(token, (tx) => tx.execute(sql`SELECT id, status FROM listings LIMIT 1`)),
    ).resolves.toBeDefined();
  });

  it("is refused listings.reply_email", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    // drizzle wraps the driver error; the Postgres code lives on `cause`.
    await expect(
      rls.rls(token, (tx) => tx.execute(sql`SELECT reply_email FROM listings LIMIT 1`)),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
