import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { type DbSchema, dbAdmin } from "./client";

type Executor = Pick<PostgresJsDatabase<DbSchema>, "execute">;

function requireSalt(salt?: string): string {
  const value = salt ?? process.env.PG_HASHIDS_SALT;
  if (!value || value.length < 8) {
    throw new Error("PG_HASHIDS_SALT must be set (min 8 chars)");
  }
  return value;
}

/**
 * Load PG_HASHIDS_SALT into the current DB transaction (is_local=true).
 * Only useful when the same `db` executor continues in that transaction —
 * never call this then `dbAdmin.execute` on a different auto-commit handle.
 * Prefer `encodePublicId` / `decodePublicId`, which pass salt as a SQL arg.
 */
export async function setHashidsSalt(opts: { db: Executor; salt?: string }): Promise<void> {
  if (!opts?.db) {
    throw new Error("setHashidsSalt requires opts.db (transaction-scoped executor)");
  }
  const salt = requireSalt(opts.salt);
  await opts.db.execute(sql`select set_config('app.pg_hashids_salt', ${salt}, true)`);
}

/**
 * Encode a bigint/integer public_code to a short URL-safe hashid.
 * Salt is passed as a bind parameter in the **same** statement as `id_encode`
 * so it cannot be lost across auto-commit executes (Sentry CRITICAL on #1779).
 */
export async function encodePublicId(
  id: number | bigint,
  opts: { db?: Executor; salt?: string } = {},
): Promise<string> {
  const salt = requireSalt(opts.salt);
  const db = opts.db ?? dbAdmin;
  // Single statement: salt is an argument, not session GUC.
  const rows = await db.execute(sql`select public.id_encode(${String(id)}::bigint, ${salt}::text, 6) as h`);
  const h = (rows[0] as { h?: string } | undefined)?.h;
  if (!h) throw new Error("id_encode returned empty");
  return h;
}

/**
 * Decode a hashid back to bigint public_code, or null if invalid.
 * Salt is a bind parameter on the same statement as `id_decode`.
 */
export async function decodePublicId(
  hash: string,
  opts: { db?: Executor; salt?: string } = {},
): Promise<bigint | null> {
  const salt = requireSalt(opts.salt);
  const db = opts.db ?? dbAdmin;
  const rows = await db.execute(sql`select (public.id_decode(${hash}::text, ${salt}::text, 6))[1] as id`);
  const id = (rows[0] as { id?: string | number | null } | undefined)?.id;
  if (id == null) return null;
  return BigInt(id);
}

/** Path segment for a shift share link: `/s/{hashid}`. */
export function shiftSharePath(hashid: string): string {
  return `/s/${hashid}`;
}

/**
 * Build the public share path for a shift given its `public_code`.
 * Returns null when public_code is missing.
 */
export async function shiftSharePathFromCode(
  publicCode: number | bigint | null | undefined,
  opts: { db?: Executor; salt?: string } = {},
): Promise<string | null> {
  if (publicCode == null) return null;
  const hash = await encodePublicId(publicCode, opts);
  return shiftSharePath(hash);
}
