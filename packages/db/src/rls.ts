import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { DbSchema } from "./client";
import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

/**
 * Minimal Supabase-shaped JWT claims object that Postgres's `auth.jwt()` SQL
 * function will see during an RLS-scoped transaction.
 */
export type RlsToken = {
  sub: string;
  /**
   * Optional because a real browser session token does not carry it. The Supabase
   * `custom_access_token_hook` only enriches tokens minted for an OAuth/MCP client
   * (ADR-020/024); a direct session-mode login carries `sub` and nothing tenant-scoped.
   * Policies keyed on `current_org_id()` therefore match nothing for those sessions —
   * see {@link buildSessionRlsToken}.
   */
  org_id?: string;
  role: string;
};

/**
 * Build the Postgres-side JWT claims object from a server-side auth context.
 * Always sets `role: "authenticated"` (the Postgres role) so policies
 * scoped `TO authenticated` fire.
 */
export function buildRlsToken(ctx: { supabaseUserId: string; orgId: string }): RlsToken {
  return {
    sub: ctx.supabaseUserId,
    org_id: ctx.orgId,
    role: "authenticated",
  };
}

/**
 * RLS token for a gift-layer PUBLIC account (a global_accounts row, no org).
 * `org_id` is empty — public-surface policies (e.g. marketplace listings) key
 * off `current_supabase_user_id()` (the `sub` claim) only, never `org_id`.
 */
export function buildPublicRlsToken(ctx: { supabaseUserId: string }): RlsToken {
  return {
    sub: ctx.supabaseUserId,
    org_id: "",
    role: "authenticated",
  };
}

/**
 * RLS token matching what a real **browser session** carries: `sub` only.
 *
 * `buildRlsToken` always sets `org_id`, and `buildPublicRlsToken` sets it to `""`. Both
 * therefore describe token shapes that a session-mode login never produces, and a policy
 * keyed on a claim nobody sends is indistinguishable from a working one when tested with
 * either. Three deny-all policies shipped that way (PLA-977/978, ADR-061).
 *
 * Use this to assert that a policy actually grants what it appears to grant. Because
 * `org_id` is absent, `current_org_id()` returns NULL and any predicate depending on it
 * fails closed — which is the point.
 */
export function buildSessionRlsToken(ctx: { supabaseUserId: string }): RlsToken {
  return {
    sub: ctx.supabaseUserId,
    role: "authenticated",
  };
}

type Tx = Parameters<Parameters<PostgresJsDatabase<DbSchema>["transaction"]>[0]>[0];

export type RlsClient = {
  db: PostgresJsDatabase<DbSchema>;
  /**
   * Open a transaction with Supabase JWT claims injected so RLS policies fire,
   * then run `fn` inside it. Equivalent SQL run on entry:
   *
   *   SELECT set_config('request.jwt.claims', $1, TRUE);
   *   SELECT set_config('request.jwt.claim.sub', $2, TRUE);
   *   SET LOCAL role authenticated;
   */
  rls: <T>(token: RlsToken, fn: (tx: Tx) => Promise<T>) => Promise<T>;
};

/**
 * Create an RLS-aware Drizzle client backed by a restricted Postgres role
 * (granted `anon` + `authenticated`, no `BYPASSRLS`). All authenticated
 * reads/writes should go through `.rls(token, fn)`.
 */
export function createRlsClient(connectionString: string): RlsClient {
  // PLA-1037: same connection-pool sizing and stall_timeout rationale as dbAdmin's client.ts — see the
  // comment there.
  const client = postgres(connectionString, { prepare: false, max: 3, idle_timeout: 20, stall_timeout: 20 });
  const db = drizzle(client, { schema: fullSchema });

  async function rls<T>(token: RlsToken, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const tokenJson = JSON.stringify(token);
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('request.jwt.claims', ${tokenJson}, TRUE)`);
      await tx.execute(sql`SELECT set_config('request.jwt.claim.sub', ${token.sub}, TRUE)`);
      await tx.execute(sql`SET LOCAL role authenticated`);
      return fn(tx);
    });
  }

  return { db, rls };
}
