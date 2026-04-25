/**
 * Auth context for the PlayaOS MCP server. Reads PLAYAOS_API_KEY from env,
 * validates it against the api_keys table, and exposes the resolved
 * { orgId, scopes } via `getApiKeyContext`.
 *
 * Each tool call re-validates so revocation takes effect immediately —
 * the validateApiKey() helper in @playa-os/db throttles last_used_at
 * writes so the DB hit is cheap.
 */

import {
  type ApiKeyContext,
  type ApiKeyScope,
  InsufficientScopeError,
  InvalidApiKeyError,
  validateApiKey,
} from "@playa-os/db";

export class MissingApiKeyError extends Error {
  constructor() {
    super("PLAYAOS_API_KEY environment variable is not set");
    this.name = "MissingApiKeyError";
  }
}

/**
 * Resolve the API key from env and validate it. Throws if missing,
 * malformed, revoked, or expired. Called by every tool handler.
 */
export async function getApiKeyContext(): Promise<ApiKeyContext> {
  const rawKey = process.env.PLAYAOS_API_KEY;
  if (!rawKey) {
    throw new MissingApiKeyError();
  }
  return validateApiKey(rawKey);
}

/**
 * Run `handler` after validating the API key and confirming it has the
 * required scope. Returns the handler's result on success; throws on
 * auth/scope failure.
 */
export async function withScope<T>(scope: ApiKeyScope, handler: (ctx: ApiKeyContext) => Promise<T>): Promise<T> {
  const ctx = await getApiKeyContext();
  if (!ctx.scopes.includes(scope)) {
    throw new InsufficientScopeError(scope);
  }
  return handler(ctx);
}

/** Re-export for convenience. */
export { InsufficientScopeError, InvalidApiKeyError };
