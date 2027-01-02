import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { createRlsClient, type RlsClient } from "./rls";
import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

/**
 * Named from the two modules rather than inferred from the spread, so a declaration that uses it
 * prints `typeof import(...)` references instead of every table's type. The inferred form sat at the
 * compiler's serialization limit and failed typecheck with TS7056 (playa-0i3qp.11.91).
 */
export type DbSchema = typeof schema & typeof relations;

const fullSchema: DbSchema = { ...schema, ...relations };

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

  // PLA-1037: postgres.js defaults to max: 10 with no idle_timeout — on a Micro-tier
  // Supabase project (max_connections: 60, ~24 of which are permanently consumed by
  // Supabase-internal infra), a handful of concurrently warm Vercel Fluid Compute
  // instances each holding up to 10 idle-forever connections exhausts the pooler's
  // backend connections and Supavisor starts rejecting checkouts (ECHECKOUTTIMEOUT).
  // Transaction-mode pooling already does the real pooling upstream — keep the local
  // pool small and let idle connections release instead of accumulating.
  //
  // stall_timeout (our driver patch) closes a connection whose server stops answering, and
  // fails its query with CONNECTION_STALLED. Without it every stall holds one of the 3 slots
  // forever. It does not limit how long a query runs, but a wait for a table lock before the
  // query starts does count. Keep it above the 15s the pooler waits for a free backend, or it
  // hides the ECHECKOUTTIMEOUT that withPoolRetry handles.
  const client = postgres(connectionString, { prepare: false, max: 3, idle_timeout: 20, stall_timeout: 20 });
  return drizzle(client, { schema: fullSchema });
}

/**
 * Lazy-initialized Drizzle client. Defers connection until first use so
 * tests that mock `dbAdmin` don't need DATABASE_URL.
 *
 * Connects as the privileged role and bypasses RLS. Use for webhooks, cron
 * handlers, system jobs, and migrations. `grep "dbAdmin"` should list every
 * privileged code path. For authenticated requests where RLS should fire,
 * use `dbRls`.
 */
export const dbAdmin: PostgresJsDatabase<DbSchema> = new Proxy({} as PostgresJsDatabase<DbSchema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});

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
