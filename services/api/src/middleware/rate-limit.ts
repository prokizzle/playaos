import { type SupabaseVerifyResult, verifySupabaseJwt } from "@playa-os/auth";
import {
  type ApiKeyContext,
  checkRateLimit,
  DEFAULT_KEY_REQUESTS_PER_MINUTE,
  DEFAULT_MEMBER_REQUESTS_PER_MINUTE,
  KEY_BUCKET,
  MEMBERS_BUCKET,
  MEMBERS_CEILING_MULTIPLIER,
  memberBucket,
  type RateLimitBucket,
  type RateLimitDecision,
} from "@playa-os/db";
import type { Context, MiddlewareHandler } from "hono";

import { TooManyRequestsError } from "../lib/errors";
import { logger } from "../lib/logger";
import { captureException, captureMessage } from "../lib/sentry";
import "../types/hono-env";
import { getApiKey } from "./api-key-auth";
import { getRequestId } from "./error-handler-context";
import { MEMBER_TOKEN_HEADER } from "./member-auth";

/** Prune expired deny-cache and fallback entries once a map holds more entries than this. */
const CACHE_CLEANUP_THRESHOLD = 10_000;
/** Give up on the counter upsert after this long and count in memory instead. */
export const RATE_LIMIT_CHECK_TIMEOUT_MS = 250;
/** Log and report a failing check at most this often per instance; the rest are counted. */
const CHECK_FAILURE_REPORT_INTERVAL_MS = 10_000;
const WINDOW_MS = 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Block {
  /** Epoch ms (app clock) when the bucket's current window ends. */
  until: number;
  limit: number;
}

interface LocalWindow {
  windowStart: number;
  count: number;
}

class RateLimitCheckTimeoutError extends Error {
  constructor(ms: number) {
    super(`rate-limit check exceeded ${ms}ms`);
    this.name = "RateLimitCheckTimeoutError";
  }
}

export interface RateLimitByKeyOptions {
  checkTimeoutMs?: number;
}

/**
 * Per-API-key abuse limiting (PLA-389, per key since ADR-136). Must run AFTER
 * apiKeyAuth() so the ApiKeyContext (keyId, rateLimitPerMinute) is on the Hono
 * context. On exceed: throws TooManyRequestsError carrying retryAfter, which
 * the global error handler maps to 429 + Retry-After. On allow: forwards
 * X-RateLimit-* headers (for the tightest bucket) so clients can self-throttle
 * without trial-and-error.
 *
 * **Buckets** (all per key, so one key's flood never touches another key):
 * - No verified member token: the key's own bucket, at the key's
 *   `rate_limit_per_minute` override, else DEFAULT_KEY_REQUESTS_PER_MINUTE.
 *   This is org-level and anonymous traffic, including a camp website's public
 *   pages.
 * - A member token (`X-PlayaOS-Member-Token`) with a valid signature: that
 *   member's own bucket (DEFAULT_MEMBER_REQUESTS_PER_MINUTE) plus a ceiling on
 *   all members of the key together (MEMBERS_CEILING_MULTIPLIER × the key's
 *   limit). Anonymous traffic through a camp website therefore cannot use up
 *   the capacity its signed-in members need, and one member cannot use up the
 *   others'. Membership of the org is not checked here (that is memberAuth's
 *   lookup); the ceiling bounds a stolen key paired with self-made accounts.
 *   The verification result is left on the context for memberAuth to reuse.
 *
 * **Deny cache**: after a denial the bucket is remembered in this instance
 * until its window ends, and later requests are refused without touching the
 * database. Without it every rejected request still runs the counter upsert,
 * and all of a bucket's requests serialize on one row lock, so a flood of 429s
 * would hold the instance's small connection pool (max 3). The first denial
 * per bucket per window in this instance also sends one Sentry event
 * (fingerprint `api-key-rate-limited`) for burst alerting.
 *
 * **When the database check fails or is slow** (over RATE_LIMIT_CHECK_TIMEOUT_MS),
 * the request is counted in memory for this instance, against the same limits,
 * instead of passing unchecked: a saturated pool is exactly when the limit
 * matters. The failure is logged (`rate_limit_check_failed`) and sent to Sentry
 * (tag `area:rate_limit_check`, fingerprint `rate-limit-check-failed`), at most
 * once per 10 s per instance. A timed-out query still finishes in the
 * background; only the wait is cut short.
 */
export function rateLimitByKey(options: RateLimitByKeyOptions = {}): MiddlewareHandler {
  const checkTimeoutMs = options.checkTimeoutMs ?? RATE_LIMIT_CHECK_TIMEOUT_MS;
  const blocked = new Map<string, Block>();
  const fallback = new Map<string, LocalWindow>();
  const reporting = { lastReportAt: Number.NEGATIVE_INFINITY, suppressed: 0 };

  return async (c: Context, next) => {
    // PLA-1207: stacked v1 mounts would otherwise call checkRateLimit (and
    // increment the counter) once per preceding router. Count at most once.
    if (c.get("rateLimitApplied")) {
      await next();
      return;
    }
    c.set("rateLimitApplied", true);

    const apiKey = getApiKey(c);
    const buckets = await bucketsFor(c, apiKey);
    const now = Date.now();

    for (const bucket of buckets) {
      const id = cacheId(apiKey.keyId, bucket.name);
      const block = blocked.get(id);
      if (block && now < block.until) {
        deny(c, block.limit, Math.max(1, Math.ceil((block.until - now) / 1000)));
      }
      if (block) blocked.delete(id);
    }

    let decision: RateLimitDecision;
    try {
      decision = await withTimeout(checkRateLimit(apiKey.keyId, buckets), checkTimeoutMs);
    } catch (err) {
      reportCheckFailure(c, apiKey, err, reporting, now);
      decision = countLocally(fallback, apiKey.keyId, buckets, now);
    }

    if (!decision.allowed) {
      blocked.set(cacheId(apiKey.keyId, decision.bucket), {
        until: now + decision.retryAfter * 1000,
        limit: decision.limit,
      });
      pruneExpired(blocked, (b) => now >= b.until);
      reportDenial(c, apiKey, decision);
      deny(c, decision.limit, decision.retryAfter);
    }

    c.header("X-RateLimit-Limit", String(decision.limit));
    c.header("X-RateLimit-Remaining", String(decision.remaining));

    await next();
  };
}

async function bucketsFor(c: Context, apiKey: ApiKeyContext): Promise<RateLimitBucket[]> {
  const keyLimit = apiKey.rateLimitPerMinute ?? DEFAULT_KEY_REQUESTS_PER_MINUTE;
  const sub = await verifiedMemberSubject(c);
  if (!sub) return [{ name: KEY_BUCKET, limit: keyLimit }];
  return [
    { name: memberBucket(sub), limit: DEFAULT_MEMBER_REQUESTS_PER_MINUTE },
    { name: MEMBERS_BUCKET, limit: keyLimit * MEMBERS_CEILING_MULTIPLIER },
  ];
}

/**
 * The `sub` of a member token with a valid signature, else null (no token, a
 * bad one, or a verifier failure: all count as key-level traffic). The result
 * is stored for memberAuth, which still rejects a bad token with 401.
 */
async function verifiedMemberSubject(c: Context): Promise<string | null> {
  const token = c.req.header(MEMBER_TOKEN_HEADER)?.trim();
  if (!token) return null;
  let result: SupabaseVerifyResult;
  try {
    result = await verifySupabaseJwt(token);
  } catch {
    return null;
  }
  c.set("memberTokenVerification", { token, result });
  if (!result.ok || typeof result.claims.sub !== "string" || !UUID_RE.test(result.claims.sub)) return null;
  return result.claims.sub;
}

function cacheId(keyId: string, bucket: string): string {
  return `${keyId}|${bucket}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RateLimitCheckTimeoutError(ms)), ms);
  });
  // The losing promise must not surface as an unhandled rejection.
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** In-memory fixed 1-minute windows, same limits, used only while the database check fails. */
function countLocally(
  windows: Map<string, LocalWindow>,
  keyId: string,
  buckets: readonly RateLimitBucket[],
  now: number,
): RateLimitDecision {
  const windowStart = now - (now % WINDOW_MS);
  const retryAfter = Math.max(1, Math.ceil((windowStart + WINDOW_MS - now) / 1000));
  let tightest: RateLimitDecision | null = null;
  let over: RateLimitDecision | null = null;

  for (const bucket of buckets) {
    const id = cacheId(keyId, bucket.name);
    let window = windows.get(id);
    if (!window || window.windowStart !== windowStart) {
      window = { windowStart, count: 0 };
      windows.set(id, window);
    }
    window.count += 1;
    const remaining = bucket.limit - window.count;
    if (remaining < 0 && !over) over = { allowed: false, limit: bucket.limit, retryAfter, bucket: bucket.name };
    if (!tightest || (tightest.allowed && remaining < tightest.remaining)) {
      tightest = { allowed: true, limit: bucket.limit, remaining: Math.max(0, remaining), bucket: bucket.name };
    }
  }
  pruneExpired(windows, (w) => w.windowStart !== windowStart);
  if (over) return over;
  if (!tightest) throw new Error("[rate-limit] no buckets to count");
  return tightest;
}

function deny(c: Context, limit: number, retryAfter: number): never {
  // Emit limit headers on 429 too — clients need limit/remaining to
  // self-throttle without trial-and-error (Greptile, PR review).
  c.header("X-RateLimit-Limit", String(limit));
  c.header("X-RateLimit-Remaining", "0");
  throw new TooManyRequestsError(retryAfter);
}

function pruneExpired<V>(map: Map<string, V>, isExpired: (value: V) => boolean): void {
  if (map.size <= CACHE_CLEANUP_THRESHOLD) return;
  for (const [id, value] of map) {
    if (isExpired(value)) map.delete(id);
  }
}

function reportDenial(c: Context, apiKey: ApiKeyContext, decision: { limit: number; bucket: string }): void {
  captureMessage("api_key_rate_limited", {
    level: "warning",
    tags: { area: "rate_limit" },
    fingerprint: ["api-key-rate-limited"],
    extra: {
      requestId: getRequestId(c),
      orgId: apiKey.orgId,
      keyId: apiKey.keyId,
      limit: decision.limit,
      // "key", "members" or "member" (the member's id is not sent).
      bucket: decision.bucket.startsWith("member:") ? "member" : decision.bucket,
    },
  });
}

function reportCheckFailure(
  c: Context,
  apiKey: ApiKeyContext,
  err: unknown,
  reporting: { lastReportAt: number; suppressed: number },
  now: number,
): void {
  if (now - reporting.lastReportAt < CHECK_FAILURE_REPORT_INTERVAL_MS) {
    reporting.suppressed += 1;
    return;
  }
  const suppressed = reporting.suppressed;
  reporting.lastReportAt = now;
  reporting.suppressed = 0;

  const requestId = getRequestId(c);
  const reason = err instanceof RateLimitCheckTimeoutError ? "timeout" : "error";
  logger.error({
    level: "error",
    event: "rate_limit_check_failed",
    reason,
    fallback: "in_memory",
    suppressed,
    requestId,
    orgId: apiKey.orgId,
    keyId: apiKey.keyId,
    errorClass: err instanceof Error ? err.name : typeof err,
  });
  captureException(
    err,
    { requestId, orgId: apiKey.orgId, keyId: apiKey.keyId, reason, suppressed },
    { area: "rate_limit_check" },
    ["rate-limit-check-failed"],
  );
}
