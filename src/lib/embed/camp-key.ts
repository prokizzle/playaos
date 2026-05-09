import { and, eq, gt, isNull, or } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { apiKeys } from "@/lib/drizzle/schema/schema";

import { createHash } from "node:crypto";

/**
 * Hash a raw camp key (pk_live_*) with SHA-256.
 * The api_keys table stores only the hash; the raw key never persists.
 */
export function hashCampKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

/**
 * Validate an embed camp key and resolve the associated org ID.
 * Returns `null` when the key is missing, malformed, revoked, or not found.
 *
 * Keys must start with `pk_live_` or `pk_test_`. This prefix check lets us
 * reject obviously-wrong values (e.g. a Clerk JWT accidentally sent in
 * X-Camp-Key) before hitting the database.
 */
export async function resolveCampKey(rawKey: string | null | undefined): Promise<string | null> {
  if (!rawKey || (!rawKey.startsWith("pk_live_") && !rawKey.startsWith("pk_test_"))) {
    return null;
  }

  const hash = hashCampKey(rawKey);
  const row = await db.query.apiKeys.findFirst({
    columns: { orgId: true },
    where: and(
      eq(apiKeys.keyHash, hash),
      isNull(apiKeys.revokedAt),
      or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, new Date().toISOString())),
    ),
  });

  return row?.orgId ?? null;
}
