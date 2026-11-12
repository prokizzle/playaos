/**
 * Integration test: browser roles execute exactly the public functions their policies need
 * (playa-0i3qp.11.114 per-function pass, `*_revoke_browser_execute_on_public_functions.sql`).
 *
 * The matrix reads its rows from the migration, so the test and the migration cannot drift. The two
 * Postgres facts the migration rests on are proven here rather than assumed:
 * - A trigger function's EXECUTE is checked when the trigger is created, not when it fires.
 * - An index expression runs as the writing user, so authenticated must keep EXECUTE on
 *   immutable_unaccent while it can update profiles.name.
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

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../supabase/migrations");
const SUFFIX = "_revoke_browser_execute_on_public_functions.sql";
const ROW = /^\s*\('([a-z_]+)', (true|false), (true|false), (true|false), (true|false)\)/gm;

/** Named exception: an inlinable SQL function with no table or function reference keeps no search_path. */
const INLINABLE_WITHOUT_SEARCH_PATH = "is_camp_headcount_profile_role";

interface FunctionRow {
  name: string;
  isDefiner: boolean;
  anon: boolean;
  authenticated: boolean;
  fixSearchPath: boolean;
}

function functionRows(): FunctionRow[] {
  const [file] = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(SUFFIX));
  if (!file) throw new Error(`no migration ending in ${SUFFIX}`);
  const text = readFileSync(resolve(MIGRATIONS_DIR, file), "utf8");
  return [...text.matchAll(ROW)].map((match) => ({
    name: match[1] ?? "",
    isDefiner: match[2] === "true",
    anon: match[3] === "true",
    authenticated: match[4] === "true",
    fixSearchPath: match[5] === "true",
  }));
}

interface FunctionState {
  prosecdef: boolean;
  anon: boolean;
  authenticated: boolean;
  rls_client: boolean;
  service_role: boolean;
  supabase_auth_admin: boolean;
  public_execute: boolean;
  proconfig: string[] | null;
}

async function functionState(name: string): Promise<FunctionState> {
  const rows = await dbAdmin.execute<FunctionState & Record<string, unknown>>(sql`
    SELECT p.prosecdef,
      has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
      has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
      has_function_privilege('rls_client', p.oid, 'EXECUTE') AS rls_client,
      has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role,
      has_function_privilege('supabase_auth_admin', p.oid, 'EXECUTE') AS supabase_auth_admin,
      (p.proacl IS NULL OR EXISTS (
        SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
      )) AS public_execute,
      p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = ${name}`);
  if (rows.length !== 1) throw new Error(`expected one public.${name}, found ${rows.length}`);
  return rows[0] as FunctionState;
}

/** Typed sentinel thrown to roll a probe transaction back. */
class RollbackError extends Error {
  constructor() {
    super("rollback");
    this.name = "RollbackError";
  }
}

async function rolledBack(run: Parameters<typeof dbAdmin.transaction>[0]): Promise<void> {
  try {
    await dbAdmin.transaction(async (tx) => {
      await run(tx);
      throw new RollbackError();
    });
  } catch (error) {
    if (!(error instanceof RollbackError)) throw error;
  }
}

describe.skipIf(!hasDb)("browser roles execute only the functions their policies need (playa-0i3qp.11.114)", () => {
  it("the 28 rows match their EXECUTE and search_path targets exactly", async () => {
    const rows = functionRows();
    expect(rows).toHaveLength(28);
    expect(rows.filter((row) => row.anon).map((row) => row.name)).toEqual(["current_org_id"]);
    expect(rows.filter((row) => row.fixSearchPath).map((row) => row.name)).toEqual([
      "get_next_interviewer",
      "inherit_shift_signup_event_id",
      "inherit_meeting_date_option_event_id",
      "inherit_meeting_rsvp_event_id",
    ]);

    const leaks: string[] = [];
    for (const row of rows) {
      const state = await functionState(row.name);
      if (state.prosecdef !== row.isDefiner) leaks.push(`${row.name}:definer=${state.prosecdef}`);
      if (state.anon !== row.anon) leaks.push(`${row.name}:anon=${state.anon}`);
      if (state.authenticated !== row.authenticated) leaks.push(`${row.name}:authenticated=${state.authenticated}`);
      if (state.rls_client !== (row.anon || row.authenticated))
        leaks.push(`${row.name}:rls_client=${state.rls_client}`);
      if (state.public_execute) leaks.push(`${row.name}:public`);
      if (!state.service_role) leaks.push(`${row.name}:service_role=false`);
      // supabase_auth_admin only ever reached these through PUBLIC; the auth hook needs none of them.
      if (state.supabase_auth_admin) leaks.push(`${row.name}:supabase_auth_admin`);
      const searchPath = state.proconfig?.find((setting) => setting.startsWith("search_path=")) ?? null;
      if (row.name === INLINABLE_WITHOUT_SEARCH_PATH) {
        if (state.proconfig !== null) leaks.push(`${row.name}:proconfig=${state.proconfig.join(";")}`);
      } else if (searchPath === null) {
        leaks.push(`${row.name}:no-search_path`);
      } else if (row.fixSearchPath && searchPath !== "search_path=public, pg_temp") {
        leaks.push(`${row.name}:${searchPath}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it("a trigger function still fires after the writing role loses EXECUTE on it", async () => {
    // No browser role can write a table with one of these triggers any more, so the writer here is
    // service_role (privileged, like dbAdmin), with its own EXECUTE revoked inside the probe.
    const pageId = `fn-grants-${randomUUID().slice(0, 8)}`;
    let result: { executable: boolean; updated_year: number } | undefined;
    await rolledBack(async (tx) => {
      await tx.execute(sql`INSERT INTO page_blocks (page_id) VALUES (${pageId})`);
      await tx.execute(
        sql.raw("REVOKE EXECUTE ON FUNCTION public.page_blocks_set_updated_at() FROM PUBLIC, service_role"),
      );
      const [privilege] = await tx.execute<{ executable: boolean }>(sql`
        SELECT has_function_privilege('service_role', 'public.page_blocks_set_updated_at()', 'EXECUTE') AS executable`);
      await tx.execute(sql.raw("SET LOCAL ROLE service_role"));
      const [row] = await tx.execute<{ updated_year: number }>(sql`
        UPDATE page_blocks SET updated_at = '2000-01-01T00:00:00Z' WHERE page_id = ${pageId}
        RETURNING extract(year FROM updated_at)::int AS updated_year`);
      result = { executable: privilege?.executable ?? true, updated_year: row?.updated_year ?? 2000 };
    });
    expect(result?.executable).toBe(false);
    // The trigger overwrote the explicit 2000-01-01 with now().
    expect(result?.updated_year).not.toBe(2000);
  });
});

/**
 * idx_profiles_name_trgm is on lower(immutable_unaccent(name)), and name is generated from first_name
 * and last_name. authenticated keeps EXECUTE so a member session can still update its own first_name;
 * without it the same update is refused.
 */
describe.skipIf(!hasRls)("profiles.name updates keep working at the target grants (playa-0i3qp.11.114)", () => {
  const suffix = randomUUID().slice(0, 8);
  const supabaseUserId = randomUUID();
  const profileId = randomUUID();
  let orgId = "";

  beforeAll(async () => {
    const [org] = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug) VALUES ('11.114 functions', ${`fn-grants-${suffix}`}) RETURNING id`);
    if (!org) throw new Error("org seed failed");
    orgId = org.id;
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email) VALUES (${supabaseUserId}, ${`fn-grants-${suffix}@functions.invalid`})`);
    await dbAdmin.execute(sql`
      INSERT INTO profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name)
      VALUES (${profileId}, ${orgId}, ${supabaseUserId}, ${`fn${suffix}`}, 'member', 'active', 'Before', '')`);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${profileId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${supabaseUserId}`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("an authenticated session still reads through a current_org_id() policy", async () => {
    // PostgREST, Storage and Realtime switch to the request role before evaluating policies, so
    // authenticated's own EXECUTE on current_org_id() is what profiles_select needs.
    const read = (claimOrgId: string) =>
      dbAdmin.transaction(async (tx) => {
        const claims = JSON.stringify({ sub: supabaseUserId, role: "authenticated", org_id: claimOrgId });
        await tx.execute(sql.raw("SET LOCAL ROLE authenticated"));
        await tx.execute(sql`SELECT set_config('request.jwt.claims', ${claims}, true)`);
        return tx.execute<{ id: string }>(sql`SELECT id FROM profiles WHERE id = ${profileId}`);
      });
    expect(await read(orgId)).toEqual([{ id: profileId }]);
    expect(await read(randomUUID())).toEqual([]);
  });

  it("an rls_client session updates its own profile name", async () => {
    const rls = createRlsClient(process.env.DATABASE_URL_RLS!);
    const rows = await rls.rls(buildRlsToken({ supabaseUserId, orgId }), (tx) =>
      tx.execute<{ name: string }>(
        sql`UPDATE profiles SET first_name = 'Émile' WHERE id = ${profileId} RETURNING name`,
      ),
    );
    expect(rows).toEqual([{ name: "Émile" }]);
  });

  it("the same update is refused once authenticated loses EXECUTE on immutable_unaccent", async () => {
    const claims = JSON.stringify({ sub: supabaseUserId, role: "authenticated", org_id: orgId });
    // drizzle wraps the driver error; the Postgres code lives on `cause`.
    await expect(
      dbAdmin.transaction(async (tx) => {
        await tx.execute(
          sql.raw("REVOKE EXECUTE ON FUNCTION public.immutable_unaccent(text) FROM PUBLIC, authenticated"),
        );
        await tx.execute(sql.raw("SET LOCAL ROLE authenticated"));
        await tx.execute(sql`SELECT set_config('request.jwt.claims', ${claims}, true)`);
        await tx.execute(sql`UPDATE profiles SET first_name = 'Zoë' WHERE id = ${profileId}`);
        // Never commit the REVOKE: if the update unexpectedly succeeds, roll back and fail below.
        throw new RollbackError();
      }),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
