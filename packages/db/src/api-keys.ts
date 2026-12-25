/**
 * API key utilities for @playaos/mcp and the public REST API.
 *
 * Keys are SHA-256 hashed before storage; raw keys are only ever returned at
 * creation time. The same `validateApiKey` function is used by MCP and REST.
 */

import { and, desc, eq, gt, isNull, or } from "drizzle-orm";

import { dbAdmin } from "./client";
import { apiKeys } from "./schema/schema";
import { createHash, randomBytes } from "node:crypto";

/** All scopes the platform recognizes. Per spec section 5: Token Scopes. */
export const API_KEY_SCOPES = [
  "members:read",
  "members:write",
  "dues:read",
  "dues:write",
  "applications:read",
  "applications:write",
  "shifts:read",
  "shifts:write",
  "documents:read",
  "documents:write",
  "emails:write",
  "emails:read",
  "org:read",
  "kitchen:read",
  "inventory:read",
  "budget:read",
  "bookkeeping:read",
  "tasks:read",
  "checkins:read",
  "checkins:write",
  "logistics:read",
  "vehicle-passes:read",
  "vehicle-passes:write",
  "sap:read",
  "sap:write",
  "vendors:read",
  "tickets:read",
  "tickets:write",
  "scholarships:read",
  "scholarships:write",
  "meetings:read",
  "meetings:write",
  "onboarding:read",
  "onboarding:write",
  "audit:read",
  "reports:read",
  "export:read",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export class InvalidApiKeyError extends Error {
  constructor(message = "Invalid or expired API key") {
    super(message);
    this.name = "InvalidApiKeyError";
  }
}

/**
 * Most active API keys an org may hold at once. Enforced in Postgres by trigger
 * `api_keys_enforce_active_key_limit` (20261225120000_api_key_rate_limits.sql,
 * ADR-136); keep the two in step. "Active" is what `validateApiKey` accepts:
 * not revoked and not expired.
 */
export const MAX_ACTIVE_API_KEYS_PER_ORG = 10;

/** Constraint name the active-key trigger raises its check_violation (23514) under. */
const ACTIVE_KEY_LIMIT_CONSTRAINT = "api_keys_active_key_limit";

/** Thrown by `createApiKey` when the org already has `MAX_ACTIVE_API_KEYS_PER_ORG` active keys. */
export class ApiKeyLimitError extends Error {
  constructor(message = `You can have at most ${MAX_ACTIVE_API_KEYS_PER_ORG} active API keys. Revoke one first.`) {
    super(message);
    this.name = "ApiKeyLimitError";
  }
}

export class InsufficientScopeError extends Error {
  constructor(required: string) {
    super(`API key missing required scope: ${required}`);
    this.name = "InsufficientScopeError";
  }
}

export interface ApiKeyContext {
  orgId: string;
  scopes: ApiKeyScope[];
  keyId: string;
  /**
   * Per-key abuse limit override (requests per minute) from
   * `api_keys.rate_limit_per_minute`. `null` = the default
   * (DEFAULT_KEY_REQUESTS_PER_MINUTE). ADR-136.
   */
  rateLimitPerMinute: number | null;
}

/** Generate a new raw API key. Format: `pk_live_<48 hex chars>` (24 random bytes). */
export function generateApiKey(): string {
  return `pk_live_${randomBytes(24).toString("hex")}`;
}

/** Hash a raw API key with SHA-256. Used for both storage and lookup. */
export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

/**
 * Validate a raw API key from a request and return the org context + scopes.
 * Updates `last_used_at` if it's older than 5 minutes (avoids hot-write contention).
 *
 * Throws `InvalidApiKeyError` if the key doesn't exist, is revoked, or is expired.
 */
export async function validateApiKey(rawKey: string): Promise<ApiKeyContext> {
  if (!rawKey?.startsWith("pk_live_")) {
    throw new InvalidApiKeyError("Malformed API key");
  }

  const keyHash = hashApiKey(rawKey);
  const now = new Date();

  const row = await findActiveKey(keyHash, now);

  if (!row) {
    throw new InvalidApiKeyError();
  }

  // Throttled last-used update: only write if older than 5 minutes
  const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
  if (!row.lastUsedAt || new Date(row.lastUsedAt) < fiveMinutesAgo) {
    await dbAdmin.update(apiKeys).set({ lastUsedAt: now.toISOString() }).where(eq(apiKeys.id, row.id));
  }

  return {
    orgId: row.orgId,
    scopes: row.scopes as ApiKeyScope[],
    keyId: row.id,
    rateLimitPerMinute: row.rateLimitPerMinute ?? null,
  };
}

/** Re-check for the rate_limit_per_minute column this often once it was found missing. */
const MISSING_COLUMN_RECHECK_MS = 60_000;
let rateLimitColumnMissingUntil = 0;

interface ActiveKeyRow {
  id: string;
  orgId: string;
  scopes: string[];
  lastUsedAt: string | null;
  rateLimitPerMinute: number | null;
}

/**
 * Look up a live key by hash. Survives `api_keys.rate_limit_per_minute` being
 * absent (SQLSTATE 42703): a merge to main applies the migration and starts
 * the API build at the same time, and if the build wins, or the migration
 * fails on its lock timeout, selecting the column would 500 every keyed
 * request. Without the column the key gets the default limit. Remove this
 * fallback once 20261225120000_api_key_rate_limits.sql is applied in prod.
 */
async function findActiveKey(keyHash: string, now: Date): Promise<ActiveKeyRow | undefined> {
  const where = and(
    eq(apiKeys.keyHash, keyHash),
    isNull(apiKeys.revokedAt),
    or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now.toISOString())),
  );
  const baseColumns = { id: true, orgId: true, scopes: true, lastUsedAt: true } as const;

  if (now.getTime() >= rateLimitColumnMissingUntil) {
    try {
      return await dbAdmin.query.apiKeys.findFirst({ where, columns: { ...baseColumns, rateLimitPerMinute: true } });
    } catch (err) {
      if (!isMissingRateLimitColumn(err)) throw err;
      rateLimitColumnMissingUntil = now.getTime() + MISSING_COLUMN_RECHECK_MS;
    }
  }

  const row = await dbAdmin.query.apiKeys.findFirst({ where, columns: baseColumns });
  return row && { ...row, rateLimitPerMinute: null };
}

/** Postgres undefined_column (42703) naming rate_limit_per_minute, bare or wrapped by Drizzle. */
function isMissingRateLimitColumn(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, message } = e as { code?: unknown; message?: unknown };
    if (code === "42703" && typeof message === "string" && message.includes("rate_limit_per_minute")) return true;
  }
  return false;
}

/** The active-key trigger's check_violation (23514, constraint api_keys_active_key_limit), bare or wrapped by Drizzle. */
export function isActiveKeyLimitError(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; e = (e as { cause?: unknown }).cause, depth++) {
    const { code, constraint_name } = e as { code?: unknown; constraint_name?: unknown };
    if (code === "23514" && constraint_name === ACTIVE_KEY_LIMIT_CONSTRAINT) return true;
  }
  return false;
}

/** Test seam: forget that the rate_limit_per_minute column was missing. */
export function __resetApiKeyColumnProbe(): void {
  rateLimitColumnMissingUntil = 0;
}

/** Throw if the API key context is missing the required scope. */
export function requireScope(ctx: ApiKeyContext, scope: ApiKeyScope): void {
  if (!ctx.scopes.includes(scope)) {
    throw new InsufficientScopeError(scope);
  }
}

/**
 * Create a new API key for an org. Returns the raw key and its database id.
 * The raw key is only returned here — it cannot be retrieved again, only
 * verified by passing it through `validateApiKey`.
 */
export async function createApiKey(input: {
  orgId: string;
  name: string;
  scopes: ApiKeyScope[];
  createdByUserId?: string;
  expiresAt?: Date | null;
}): Promise<{ rawKey: string; id: string }> {
  const rawKey = generateApiKey();
  const keyHash = hashApiKey(rawKey);

  let row: { id: string } | undefined;
  try {
    [row] = await dbAdmin
      .insert(apiKeys)
      .values({
        orgId: input.orgId,
        keyHash,
        name: input.name,
        scopes: input.scopes,
        createdByUserId: input.createdByUserId,
        expiresAt: input.expiresAt?.toISOString() ?? null,
      })
      .returning({ id: apiKeys.id });
  } catch (err) {
    if (isActiveKeyLimitError(err)) throw new ApiKeyLimitError();
    throw err;
  }

  if (!row) throw new Error("Failed to create API key");

  return { rawKey, id: row.id };
}

/** Mark an API key as revoked. Idempotent. */
export async function revokeApiKey(orgId: string, keyId: string): Promise<void> {
  await dbAdmin
    .update(apiKeys)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(apiKeys.id, keyId), eq(apiKeys.orgId, orgId), isNull(apiKeys.revokedAt)));
}

/** List non-revoked keys for an org (raw key hashes never returned). */
export async function listApiKeys(orgId: string) {
  return dbAdmin.query.apiKeys.findMany({
    where: and(eq(apiKeys.orgId, orgId), isNull(apiKeys.revokedAt)),
    columns: {
      id: true,
      name: true,
      scopes: true,
      lastUsedAt: true,
      expiresAt: true,
      createdAt: true,
    },
    orderBy: desc(apiKeys.createdAt),
  });
}
