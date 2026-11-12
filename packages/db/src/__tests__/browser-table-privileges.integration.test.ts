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
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

const hasDb = !!process.env.DATABASE_URL;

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
});
