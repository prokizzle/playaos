import { type ApiKeyContext, type ApiKeyScope, InvalidApiKeyError, validateApiKey } from "@playa-os/db";
import type { Context, MiddlewareHandler } from "hono";

import { ForbiddenError, UnauthenticatedError } from "../lib/errors";
import "../types/hono-env";

export type { ApiKeyContext, ApiKeyScope };

/**
 * Hono middleware that validates a `pk_live_*` API key from the
 * `Authorization: Bearer` header and stores the resolved context
 * (orgId, scopes, keyId) in the Hono context under `apiKey`.
 */
export function apiKeyAuth(): MiddlewareHandler {
  return async (c: Context, next) => {
    // PLA-1207: every v1 sub-router mounts at "/" with use("*", ...withApiKey()),
    // so Hono runs this middleware once per preceding router. Skip the DB lookup
    // when an earlier mount already resolved the key for this request.
    if (c.get("apiKey")) {
      await next();
      return;
    }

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
  const ctx = c.get("apiKey");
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
