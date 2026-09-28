/**
 * API key utilities for @playaos/mcp and the public REST API.
 *
 * Keys are SHA-256 hashed before storage; raw keys are only ever returned at
 * creation time. The same `validateApiKey` function is used by MCP and REST.
 */

import { and, desc, eq, gt, isNull, or } from "drizzle-orm";

import { dbAdmin } from "./client";
import { type PlanId, toPlanId } from "./plans";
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
  /** Plan tier of the org owning this key — drives per-tier rate limiting (PLA-389). */
  plan: PlanId;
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

  const row = await dbAdmin.query.apiKeys.findFirst({
    where: and(
      eq(apiKeys.keyHash, keyHash),
      isNull(apiKeys.revokedAt),
      or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now.toISOString())),
    ),
    columns: { id: true, orgId: true, scopes: true, lastUsedAt: true },
    // JOIN the org row in the same query so per-tier rate limiting (PLA-389)
    // doesn't pay an extra roundtrip per request.
    with: { organization: { columns: { plan: true } } },
  });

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
    plan: toPlanId(row.organization?.plan),
  };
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

  const [row] = await dbAdmin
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
