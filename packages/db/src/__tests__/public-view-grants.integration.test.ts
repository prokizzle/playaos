/**
 * Runtime checks for 20261103120000_lock_down_public_views_and_definer_functions (playa-0i3qp.20).
 *
 * - Every non-extension public view is security_invoker, so the underlying table RLS applies.
 * - No browser role (anon, authenticated, rls_client) can read any public view through PostgREST.
 * - security_invoker is what keeps a view tenant-scoped: if a view is ever granted to authenticated
 *   again, an org A member still sees no org B rows.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "public_view_grants";
const YEAR = 2031;

/**
 * Security-invoker views still readable by member sessions under table RLS. The three event report
 * views lost their authenticated grant in the playa-0i3qp.11.114 per-view pass (dbAdmin readers
 * only); member_current_year keeps it for shipped mobile clients.
 */
const AUTHENTICATED_VIEWS = ["member_current_year"];

/** Views the advisor flagged, named in the bead's acceptance criteria. */
const NAMED_VIEWS = ["kitchen_allergy_alerts", "member_dues_status", "user_payment_breakdown"];

function errorChain(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) messages.push(current.message);
  return messages.join(" | ");
}

/** Typed sentinel thrown to force the wrapping transaction to roll back. */
class RollbackError extends Error {
  constructor() {
    super("rollback");
    this.name = "RollbackError";
  }
}

function isRollback(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof RollbackError) return true;
  }
  return false;
}

const BROWSER_ROLES = ["anon", "authenticated", "rls_client"] as const;
type BrowserRole = (typeof BROWSER_ROLES)[number];

/** Quote a Postgres identifier, doubling embedded double-quotes. */
function quoteIdent(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

/** Build `SELECT * FROM public."<view>" LIMIT 1` with an allowlisted, quoted view name. */
function selectFromView(view: string) {
  if (!(NAMED_VIEWS as readonly string[]).includes(view)) throw new Error(`view not allowlisted: ${view}`);
  return sql.raw(`SELECT * FROM public.${quoteIdent(view)} LIMIT 1`);
}

/** Run `query` as a browser role inside a transaction that always rolls back. */
async function asRole(role: BrowserRole, query: ReturnType<typeof sql>, setup: ReturnType<typeof sql>[] = []) {
  if (!(BROWSER_ROLES as readonly string[]).includes(role)) throw new Error(`role not allowlisted: ${role}`);
  let rows: Record<string, unknown>[] = [];
  let error: unknown;
  try {
    await dbAdmin.transaction(async (tx) => {
      for (const statement of setup) await tx.execute(statement);
      await tx.execute(sql.raw(`SET LOCAL ROLE ${quoteIdent(role)}`));
      rows = await tx.execute(query);
      throw new RollbackError();
    });
  } catch (caught) {
    if (!isRollback(caught)) error = caught;
  }
  return { rows, error };
}

describe.skipIf(!hasRls)("public view grants (integration)", () => {
  const userA = "b2b2b2b2-0000-4000-8000-000000000001";
  const userB = "b2b2b2b2-0000-4000-8000-000000000002";
  let orgA: string;
  let orgB: string;

  beforeAll(async () => {
    const ids: string[] = [];
    for (const label of ["a", "b"]) {
      const rows = await dbAdmin.execute<{ id: string }>(sql`
        INSERT INTO organizations (name, slug)
        VALUES (${`View grants ${label}`}, ${`org-${SUFFIX}-${label}`.replaceAll("_", "-")})
        ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
        RETURNING id
      `);
      ids.push(rows[0].id);
    }
    [orgA, orgB] = ids;

    for (const [userId, orgId, label] of [
      [userA, orgA, "a"],
      [userB, orgB, "b"],
    ] as const) {
      await withLegacyAnnualSeed(dbAdmin, (tx) =>
        tx.execute(sql`
        INSERT INTO camp_years (org_id, year, status) VALUES (${orgId}, ${YEAR}, 'active')
        ON CONFLICT DO NOTHING
      `),
      );
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email) VALUES (${userId}, ${`${label}+auth+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
        VALUES (${randomUUID()}, ${`${label}+${SUFFIX}@example.com`}, ${`VG${label.toUpperCase()}${YEAR}`},
          ${orgId}, ${userId}, ${label}, 'Test', 'member', 'active')
        ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL DO NOTHING
      `);
    }
  });

  afterAll(async () => {
    for (const orgId of [orgA, orgB].filter(Boolean)) {
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
      await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
    }
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${userA}, ${userB})`);
    for (const orgId of [orgA, orgB].filter(Boolean)) {
      await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
    }
  });

  it("every non-extension public view is security_invoker", async () => {
    const rows = await dbAdmin.execute<{ relname: string }>(sql`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'v'
        AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
          WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
        )
        AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)
    `);
    expect(rows.map((row) => row.relname)).toEqual([]);
  });

  it("browser roles hold privileges only on the reviewed security_invoker views", async () => {
    // Extension-owned views (pg_stat_statements*, hypopg*) belong to supabase_admin; the migration
    // role cannot change their grants, so they are out of scope here.
    const rows = await dbAdmin.execute<{ relname: string; grantee: string; privileges: string }>(sql`
      SELECT c.relname, r.rolname AS grantee,
        concat_ws(',',
          CASE WHEN has_table_privilege(r.rolname, c.oid, 'SELECT') THEN 'SELECT' END,
          CASE WHEN has_table_privilege(r.rolname, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') THEN 'WRITE' END
        ) AS privileges
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN (VALUES ('anon'), ('authenticated'), ('rls_client')) AS r(rolname)
      WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
        AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
          WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
        )
        AND has_table_privilege(r.rolname, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      ORDER BY 1, 2
    `);
    const expected = AUTHENTICATED_VIEWS.flatMap((relname) => [
      { relname, grantee: "authenticated", privileges: "SELECT" },
      { relname, grantee: "rls_client", privileges: "SELECT" },
    ]);
    expect(rows).toEqual(expected);
  });

  it.each(NAMED_VIEWS)("anon gets permission denied on %s", async (view) => {
    const { error } = await asRole("anon", selectFromView(view));
    expect(errorChain(error)).toContain("permission denied");
  });

  it.each(NAMED_VIEWS)("an authenticated rls_client session gets permission denied on %s", async (view) => {
    const token = buildRlsToken({ supabaseUserId: userA, orgId: orgA });
    await expect(dbRls.rls(token, (tx) => tx.execute(selectFromView(view)))).rejects.toSatisfy((e: unknown) =>
      errorChain(e).includes("permission denied"),
    );
  });

  it("security_invoker keeps member_dues_status tenant-scoped even if it is granted again", async () => {
    // Control: the view does hold an org B row, so a zero below is not vacuous.
    const adminRows = await dbAdmin.execute(sql`
      SELECT 1 FROM public.member_dues_status WHERE org_id = ${orgB} AND year = ${YEAR}
    `);
    expect(adminRows.length).toBe(1);

    const claims = JSON.stringify(buildRlsToken({ supabaseUserId: userA, orgId: orgA }));
    const { rows, error } = await asRole(
      "authenticated",
      // SELECT * so every column is evaluated, including has_user_logged_in(); a narrower select
      // lets the planner prune it and hides the function grant a real re-grant would also need.
      sql`SELECT * FROM public.member_dues_status WHERE year = ${YEAR} AND org_id IN (${orgA}, ${orgB})`,
      [
        sql`GRANT SELECT ON public.member_dues_status TO authenticated`,
        sql`GRANT EXECUTE ON FUNCTION public.has_user_logged_in(uuid) TO authenticated`,
        sql`SELECT set_config('request.jwt.claims', ${claims}, TRUE)`,
        sql`SELECT set_config('request.jwt.claim.sub', ${userA}, TRUE)`,
      ],
    );
    expect(error).toBeUndefined();
    expect(rows.map((row) => row.org_id)).not.toContain(orgB);
  });
});
