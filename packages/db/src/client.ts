import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { createRlsClient, type RlsClient } from "./rls";
import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

export type DbSchema = typeof fullSchema;

let _db: PostgresJsDatabase<DbSchema> | undefined;

function createDb(): PostgresJsDatabase<DbSchema> {
  // The marketing/public project (Vercel `playa-os`) provisions POSTGRES_URL
  // (the Supabase pooler string) rather than DATABASE_URL — fall back to it so
  // anonymous marketplace reads work there. Other projects set DATABASE_URL, so
  // the fallback is only used when it's absent.
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL or POSTGRES_URL must be set");
  }

  const client = postgres(connectionString, { prepare: false });
  return drizzle(client, { schema: fullSchema });
}

/**
 * Lazy-initialized Drizzle client. Defers connection until first use so
 * tests that mock `db` don't need DATABASE_URL.
 *
 * Legacy export — connects as the privileged role and bypasses RLS. New
 * code should use `dbAdmin` (same instance, clearer name) for explicit
 * admin paths, or `dbRls` for authenticated requests where RLS should fire.
 */
export const db = new Proxy({} as PostgresJsDatabase<DbSchema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});

/**
 * Alias for `db`. Use this in new code for any path that legitimately
 * bypasses RLS — webhooks, cron handlers, system jobs, migrations.
 * `grep "dbAdmin"` should list every privileged code path.
 */
export const dbAdmin = db;

let _dbRls: RlsClient | undefined;

function createDbRls(): RlsClient {
  const connectionString = process.env.DATABASE_URL_RLS;
  if (!connectionString) {
    throw new Error("DATABASE_URL_RLS must be set");
  }
  return createRlsClient(connectionString);
}

/**
 * Lazy-initialized RLS-enforced Drizzle client. Connects as the restricted
 * `rls_client` Postgres role (granted `anon` + `authenticated`, no
 * `BYPASSRLS`). Use `dbRls.rls(token, async (tx) => …)` to run queries
 * inside a transaction where RLS policies fire against the injected
 * Supabase JWT claims.
 *
 * Defers connection until first access so tests that mock `dbRls` don't
 * need `DATABASE_URL_RLS` set.
 */
export const dbRls = new Proxy({} as RlsClient, {
  get(_target, prop, receiver) {
    _dbRls ??= createDbRls();
    return Reflect.get(_dbRls, prop, receiver);
  },
});
