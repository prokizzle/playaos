import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { type DbSchema, dbAdmin } from "./client";

type Executor = Pick<PostgresJsDatabase<DbSchema>, "execute">;

/**
 * Load PG_HASHIDS_SALT into the DB session (transaction-local when `true`).
 * Call once per privileged connection that will encode/decode.
 */
export async function setHashidsSalt(opts: { db?: Executor; salt?: string } = {}): Promise<void> {
  const salt = opts.salt ?? process.env.PG_HASHIDS_SALT;
  if (!salt || salt.length < 8) {
    throw new Error("PG_HASHIDS_SALT must be set (min 8 chars)");
  }
  const db = opts.db ?? dbAdmin;
  await db.execute(sql`select set_config('app.pg_hashids_salt', ${salt}, true)`);
}

/** Encode a bigint/integer primary public_code to a short URL-safe hashid. */
export async function encodePublicId(id: number | bigint, opts: { db?: Executor } = {}): Promise<string> {
  await setHashidsSalt({ db: opts.db });
  const db = opts.db ?? dbAdmin;
  const rows = await db.execute(sql`select public.playaos_id_encode(${String(id)}::bigint) as h`);
  const h = (rows[0] as { h?: string } | undefined)?.h;
  if (!h) throw new Error("playaos_id_encode returned empty");
  return h;
}

/** Decode a hashid back to bigint public_code, or null if invalid. */
export async function decodePublicId(hash: string, opts: { db?: Executor } = {}): Promise<bigint | null> {
  await setHashidsSalt({ db: opts.db });
  const db = opts.db ?? dbAdmin;
  const rows = await db.execute(sql`select public.playaos_id_decode(${hash}) as id`);
  const id = (rows[0] as { id?: string | number | null } | undefined)?.id;
  if (id == null) return null;
  return BigInt(id);
}

/** Path segment for a shift share link: `/s/{hashid}`. */
export function shiftSharePath(hashid: string): string {
  return `/s/${hashid}`;
}
