import { type ApiKeyContext, type ApiKeyScope, InvalidApiKeyError, validateApiKey } from "@playa-os/db";
import type { Context, MiddlewareHandler } from "hono";

import { ForbiddenError, UnauthenticatedError } from "../lib/errors.js";

export type { ApiKeyContext, ApiKeyScope };

/**
 * Hono middleware that validates a `pk_live_*` API key from the
 * `Authorization: Bearer` header and stores the resolved context
 * (orgId, scopes, keyId) in the Hono context under `apiKey`.
 */
export function apiKeyAuth(): MiddlewareHandler {
  return async (c: Context, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      throw new UnauthenticatedError("Missing or invalid Authorization header");
    }

    const rawKey = authHeader.slice(7);

    try {
      const ctx = await validateApiKey(rawKey);
      c.set("apiKey", ctx);
    } catch (err) {
      if (err instanceof InvalidApiKeyError) {
        throw new UnauthenticatedError(err.message);
      }
      throw err;
    }

    await next();
  };
}

/** Read the validated API key context stored by `apiKeyAuth()` middleware. */
export function getApiKey(c: Context): ApiKeyContext {
  const ctx = c.get("apiKey") as ApiKeyContext | undefined;
  if (!ctx) throw new UnauthenticatedError("No API key context in request");
  return ctx;
}

/**
 * Assert the validated API key has `scope`. Throws 403 if missing.
 * Call after `apiKeyAuth()` middleware has run.
 */
export function requireApiScope(c: Context, scope: ApiKeyScope): ApiKeyContext {
  const ctx = getApiKey(c);
  if (!ctx.scopes.includes(scope)) {
    throw new ForbiddenError(`API key missing required scope: ${scope}`);
  }
  return ctx;
}
