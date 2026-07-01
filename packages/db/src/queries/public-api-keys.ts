import { and, asc, eq, isNull } from "drizzle-orm";

import { db } from "../client";
import { publicApiKeys } from "../schema/schema";
import { createHash, randomBytes } from "node:crypto";

export interface PublicApiKey {
  id: string;
  label: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string | null;
}

const KEY_BYTES = 32;
const PREFIX = "pk_user_";
const DISPLAY_PREFIX_LEN = PREFIX.length + 8;

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Generate a pk_user_ key. Returns { raw, hashed, prefix }. Show raw once. */
export function generatePersonalApiKey(): { raw: string; hashed: string; prefix: string } {
  const raw = `${PREFIX}${randomBytes(KEY_BYTES).toString("hex")}`;
  const hashed = hashKey(raw);
  const prefix = raw.slice(0, DISPLAY_PREFIX_LEN);
  return { raw, hashed, prefix };
}

/** List non-revoked keys for a user. */
export async function listPublicApiKeys(supabaseUserId: string): Promise<PublicApiKey[]> {
  return db
    .select({
      id: publicApiKeys.id,
      label: publicApiKeys.label,
      keyPrefix: publicApiKeys.keyPrefix,
      scopes: publicApiKeys.scopes,
      lastUsedAt: publicApiKeys.lastUsedAt,
      createdAt: publicApiKeys.createdAt,
    })
    .from(publicApiKeys)
    .where(and(eq(publicApiKeys.supabaseUserId, supabaseUserId), isNull(publicApiKeys.revokedAt)))
    .orderBy(asc(publicApiKeys.createdAt));
}

/** Create a new API key. Returns the raw key — show once, never stored. */
export async function createPublicApiKey(
  supabaseUserId: string,
  label: string,
): Promise<{ id: string; raw: string; prefix: string }> {
  const { raw, hashed, prefix } = generatePersonalApiKey();
  const [row] = await db
    .insert(publicApiKeys)
    .values({
      supabaseUserId,
      label,
      keyHash: hashed,
      keyPrefix: prefix,
      scopes: [],
    })
    .returning({ id: publicApiKeys.id });
  if (!row) throw new Error("createPublicApiKey: insert returned no row");
  return { id: row.id, raw, prefix };
}

/** Revoke an API key by ID (owner-scoped). */
export async function revokePublicApiKey(supabaseUserId: string, id: string): Promise<void> {
  await db
    .update(publicApiKeys)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(publicApiKeys.id, id), eq(publicApiKeys.supabaseUserId, supabaseUserId)));
}

/** Revoke all of a user's still-active keys (e.g. on account deactivation). */
export async function revokeAllPublicApiKeys(supabaseUserId: string): Promise<void> {
  await db
    .update(publicApiKeys)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(publicApiKeys.supabaseUserId, supabaseUserId), isNull(publicApiKeys.revokedAt)));
}
