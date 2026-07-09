import { dbAdmin } from "@playa-os/db/client";
import { campKeys } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { createHash } from "node:crypto";

/**
 * Hash a raw camp key (pk_live_*) with SHA-256.
 * Kept for legacy api_keys callers; embed camp keys are stored in camp_keys.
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
  /** The key's embed-origin allowlist (PLA-934). `null` when the key is missing/revoked. */
  allowedEmbedOrigins: string[] | null;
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
 * Resolve a camp key row (orgId + embed-origin allowlist) with caching.
 * Returns `null` when the key is missing, malformed, revoked, or not found.
 *
 * Keys must start with `pk_live_` or `pk_test_`. This prefix check lets us
 * reject obviously-wrong values (e.g. a bearer JWT accidentally sent in
 * X-Camp-Key) before hitting the database.
 *
 * One DB round-trip populates both `resolveCampKey` and `getAllowedEmbedOrigins`.
 * Resolutions are cached (valid: 5 min, invalid: 30 s) to reduce DB load.
 */
async function resolveCampKeyEntry(rawKey: string | null | undefined): Promise<CampKeyCacheEntry | null> {
  if (!rawKey || (!rawKey.startsWith("pk_live_") && !rawKey.startsWith("pk_test_"))) {
    return null;
  }

  const now = Date.now();
  cleanupCampKeyCache(now);

  const cached = campKeyCache.get(rawKey);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  const row = await dbAdmin.query.campKeys.findFirst({
    columns: { orgId: true, allowedEmbedOrigins: true },
    where: and(eq(campKeys.key, rawKey), isNull(campKeys.revokedAt)),
  });

  const orgId = row?.orgId ?? null;
  const entry: CampKeyCacheEntry = {
    orgId,
    allowedEmbedOrigins: orgId ? (row?.allowedEmbedOrigins ?? null) : null,
    expiresAt: now + (orgId ? CAMP_KEY_CACHE_TTL_MS : CAMP_KEY_CACHE_NULL_TTL_MS),
  };
  if (campKeyCache.size < CAMP_KEY_CACHE_MAX_ENTRIES || campKeyCache.has(rawKey)) {
    campKeyCache.set(rawKey, entry);
  }
  return entry;
}

/**
 * Validate an embed camp key and resolve the associated org ID.
 * Returns `null` when the key is missing, malformed, revoked, or not found.
 */
export async function resolveCampKey(rawKey: string | null | undefined): Promise<string | null> {
  const entry = await resolveCampKeyEntry(rawKey);
  return entry?.orgId ?? null;
}

/**
 * Resolve a camp key's embed-origin allowlist (`camp_keys.allowed_embed_origins`) for the
 * CORS layer (PLA-934). Returns `null` when the key is missing/malformed/revoked OR has no
 * allowlist configured — callers treat `null` and `[]` as "no third-party origin permitted".
 * Shares the same cache + DB round-trip as {@link resolveCampKey}.
 */
export async function getAllowedEmbedOrigins(rawKey: string | null | undefined): Promise<string[] | null> {
  const entry = await resolveCampKeyEntry(rawKey);
  return entry?.allowedEmbedOrigins ?? null;
}
