import { type ApiKeyContext, type ApiKeyScope, InvalidApiKeyError, validateApiKey } from "@playa-os/db";
import type { Context, MiddlewareHandler } from "hono";

import { clientIpFromHeaders, ipBucketKey } from "../lib/client-ip";
import { ForbiddenError, TooManyRequestsError, UnauthenticatedError } from "../lib/errors";
import { logger } from "../lib/logger";
import { captureMessage } from "../lib/sentry";
import "../types/hono-env";
import { type ApiKeyAuthThrottle, createApiKeyAuthThrottle } from "./api-key-auth-throttle";
import { getRequestId } from "./error-handler-context";
import { createHash } from "node:crypto";

export type { ApiKeyContext, ApiKeyScope };

/** Log every Nth refusal from a throttled IP (plus the first) so a flood stays a few lines. */
const THROTTLED_LOG_EVERY = 100;

type AuthFailureReason = "missing_header" | "malformed" | "invalid";

/**
 * One throttle per instance, shared by every router mount: withApiKey() builds
 * a new apiKeyAuth() per v1 sub-router, and per-mount state would split an
 * IP's failures across ~70 buckets.
 */
const sharedThrottle = createApiKeyAuthThrottle();

/**
 * Hono middleware that validates a `pk_live_*` API key from the
 * `Authorization: Bearer` header and stores the resolved context
 * (orgId, scopes, keyId, rateLimitPerMinute) in the Hono context under `apiKey`.
 *
 * Failed authentication is throttled per client IP (api-key-auth-throttle.ts,
 * ADR-136; IPv6 bucketed by /64): each failure logs `api_key_auth_failed`; an
 * IP past a limit gets 429 + Retry-After without a database lookup and logs
 * `api_key_auth_throttled`. A well-formed key is refused only after the
 * second, higher limit on well-formed-key failures, so another tenant's 401s
 * on a shared egress IP do not lock out a valid camp key.
 *
 * Timing: the throttled path answers without a lookup, so it is faster than a
 * 401, but its status (429) already says so; it reveals nothing about whether a
 * key exists. Otherwise timing is as before: a malformed key fails without a
 * lookup, a well-formed key costs one indexed lookup whether or not it exists.
 */
export function apiKeyAuth(options: { throttle?: ApiKeyAuthThrottle } = {}): MiddlewareHandler {
  const throttle = options.throttle ?? sharedThrottle;

  return async (c: Context, next) => {
    // PLA-1207: every v1 sub-router mounts at "/" with use("*", ...withApiKey()),
    // so Hono runs this middleware once per preceding router. Skip the DB lookup
    // when an earlier mount already resolved the key for this request.
    if (c.get("apiKey")) {
      await next();
      return;
    }

    const authHeader = c.req.header("Authorization");
    const rawKey = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const ip = clientIpFromHeaders((name) => c.req.header(name));
    const ipBucket = ipBucketKey(ip);
    // A local cache key for the known-good set, never logged. SHA-256 of the raw
    // key, the same digest api_keys stores.
    const keyHash = rawKey?.startsWith("pk_live_") ? createHash("sha256").update(rawKey).digest("hex") : null;

    const refused = throttle.check(ipBucket, keyHash, Date.now());
    if (refused) {
      if (refused.rejected === 1 || refused.rejected % THROTTLED_LOG_EVERY === 0) {
        logger.warn({
          level: "warn",
          event: "api_key_auth_throttled",
          phase: "rejecting",
          requestId: getRequestId(c),
          ip,
          ipBucket,
          method: c.req.method,
          path: c.req.path,
          rejected: refused.rejected,
          retryAfter: refused.retryAfter,
        });
      }
      throw new TooManyRequestsError(refused.retryAfter);
    }

    if (rawKey === null) {
      recordFailure(c, throttle, ip, ipBucket, "missing_header");
      throw new UnauthenticatedError("Missing or invalid Authorization header");
    }

    try {
      const ctx = await validateApiKey(rawKey);
      c.set("apiKey", ctx);
    } catch (err) {
      if (err instanceof InvalidApiKeyError) {
        recordFailure(c, throttle, ip, ipBucket, keyHash === null ? "malformed" : "invalid");
        throw new UnauthenticatedError(err.message);
      }
      throw err;
    }
    if (keyHash !== null) throttle.rememberValidKey(keyHash, Date.now());

    await next();
  };
}

function recordFailure(
  c: Context,
  throttle: ApiKeyAuthThrottle,
  ip: string,
  ipBucket: string,
  reason: AuthFailureReason,
): void {
  const { failures, keyFailures, tripped } = throttle.recordFailure(ipBucket, Date.now(), reason === "invalid");
  const requestId = getRequestId(c);
  const fields = { requestId, ip, ipBucket, method: c.req.method, path: c.req.path, failures, keyFailures };
  logger.warn({ level: "warn", event: "api_key_auth_failed", reason, ...fields });
  if (!tripped) return;
  logger.warn({ level: "warn", event: "api_key_auth_throttled", phase: "tripped", scope: tripped, ...fields });
  // One Sentry event per IP per threshold per window, grouped into one issue, so
  // a Sentry alert rule on this issue fires on failed-auth bursts (401s from one
  // source).
  captureMessage("api_key_auth_throttled", {
    level: "warning",
    tags: { area: "auth_throttle" },
    fingerprint: ["api-key-auth-throttled"],
    extra: { ...fields, scope: tripped },
  });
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
