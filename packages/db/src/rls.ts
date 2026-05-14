import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { DbSchema } from "./client";
import * as relations from "./schema/relations";
import * as schema from "./schema/schema";

const fullSchema = { ...schema, ...relations };

/**
 * Minimal Clerk-shaped JWT claims object that Postgres's `auth.jwt()` SQL
 * function will see during an RLS-scoped transaction. This is NOT verified
 * inside the transaction — Clerk verifies the session at the edge in
 * `proxy.ts` and we forward the trusted claims here.
 */
export type RlsToken = {
  sub: string;
  publicMetadata: { orgId: string };
  role: string;
};

/**
 * Build the Postgres-side JWT claims object from a server-side auth context.
 * Always sets `role: "authenticated"` (the Postgres role) so policies
 * scoped `TO authenticated` fire.
 */
export function buildRlsToken(ctx: { clerkUserId: string; orgId: string }): RlsToken {
  return {
    sub: ctx.clerkUserId,
    publicMetadata: { orgId: ctx.orgId },
    role: "authenticated",
  };
}

type Tx = Parameters<Parameters<PostgresJsDatabase<DbSchema>["transaction"]>[0]>[0];

export type RlsClient = {
  db: PostgresJsDatabase<DbSchema>;
  /**
   * Open a transaction with Clerk JWT claims injected so RLS policies fire,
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
  const client = postgres(connectionString, { prepare: false });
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
