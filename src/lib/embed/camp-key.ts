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

// Cache resolved camp keys to avoid a DB round-trip on every embed request.
// Valid resolutions cached for 5 minutes; null (invalid/revoked) cached for
// 30 seconds to prevent DB amplification from repeated probes of the same key.
// Trade-off: a revoked key remains usable for up to CAMP_KEY_CACHE_TTL_MS after
// revocation. Acceptable for an embed API; use shorter TTL if stricter revocation
// is required.
export const CAMP_KEY_CACHE_TTL_MS = 5 * 60 * 1000;
export const CAMP_KEY_CACHE_NULL_TTL_MS = 30_000;
const CAMP_KEY_CACHE_CLEANUP_MS = 60 * 1000;
// Limits memory from unique-key spray attacks (many distinct keys within a TTL window).
const CAMP_KEY_CACHE_MAX_ENTRIES = 10_000;

interface CampKeyCacheEntry {
  orgId: string | null;
  expiresAt: number;
}

const campKeyCache = new Map<string, CampKeyCacheEntry>();
let lastCampKeyCacheCleanup = Date.now();

function cleanupCampKeyCache(now: number): void {
  if (now - lastCampKeyCacheCleanup < CAMP_KEY_CACHE_CLEANUP_MS) return;
  for (const [key, entry] of campKeyCache) {
    if (entry.expiresAt <= now) campKeyCache.delete(key);
  }
  lastCampKeyCacheCleanup = now;
}

/** Clear the in-memory cache. Only used in tests. */
export function clearCampKeyCache(): void {
  campKeyCache.clear();
}

/**
 * Validate an embed camp key and resolve the associated org ID.
 * Returns `null` when the key is missing, malformed, revoked, or not found.
 *
 * Keys must start with `pk_live_` or `pk_test_`. This prefix check lets us
 * reject obviously-wrong values (e.g. a Clerk JWT accidentally sent in
 * X-Camp-Key) before hitting the database.
 *
 * Resolutions are cached (valid: 5 min, invalid: 30 s) to reduce DB load.
 */
export async function resolveCampKey(rawKey: string | null | undefined): Promise<string | null> {
  if (!rawKey || (!rawKey.startsWith("pk_live_") && !rawKey.startsWith("pk_test_"))) {
    return null;
  }

  const now = Date.now();
  cleanupCampKeyCache(now);

  const cached = campKeyCache.get(rawKey);
  if (cached && cached.expiresAt > now) {
    return cached.orgId;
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

  const orgId = row?.orgId ?? null;
  if (campKeyCache.size < CAMP_KEY_CACHE_MAX_ENTRIES || campKeyCache.has(rawKey)) {
    campKeyCache.set(rawKey, {
      orgId,
      expiresAt: now + (orgId ? CAMP_KEY_CACHE_TTL_MS : CAMP_KEY_CACHE_NULL_TTL_MS),
    });
  }
  return orgId;
}
