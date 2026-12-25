/**
 * Failed-auth throttle and logging for the public MCP route (/mcp, ADR-136).
 *
 * `/mcp` sits outside the Hono pipeline, so `apiKeyAuth()`'s throttle never
 * sees it. This applies the same per-IP throttle (`createApiKeyAuthThrottle`,
 * its own instance) around `withMcpAuth`:
 *
 * - `checkMcpAuthThrottle(req)` runs before authentication and refuses a
 *   throttled IP with 429, before any database lookup.
 * - `recordMcpAuthOutcome(req, status)` runs after it: a 401 for a presented
 *   credential logs `mcp_auth_failed` and, for the credential kinds below,
 *   counts a failure; a verified `pk_user_*` key is remembered as known-good.
 *
 * What is counted, by credential kind:
 * - **No credential**: never counted or refused. An MCP client's first request
 *   is unauthenticated by design (it reads `WWW-Authenticate` to find the OAuth
 *   server), and hosted connectors make it from shared egress IPs.
 * - **`pk_user_*`**: counted as a well-formed-key failure (each costs a
 *   database lookup); refused past the well-formed-key threshold unless this
 *   instance has seen the key succeed.
 * - **JWT-shaped**: logged, not counted. Verification is local (JWKS), and an
 *   expired OAuth token is a routine 401 that the client answers by refreshing,
 *   which would add up on a provider's shared IP.
 * - **Anything else** (`Authorization: x`, another scheme): counted, and
 *   refused past the first threshold.
 *
 * The trip sends the same Sentry message as the API's throttle
 * (`api_key_auth_throttled`, fingerprint `api-key-auth-throttled`) with tag
 * `surface: mcp`, so one alert rule covers both.
 */

import { type ApiKeyAuthThrottle, createApiKeyAuthThrottle } from "../middleware/api-key-auth-throttle";
import { clientIpFromHeaders, ipBucketKey } from "./client-ip";
import { logger } from "./logger";
import { captureMessage } from "./sentry";
import { createHash } from "node:crypto";

type CredentialKind = "pk_user" | "jwt" | "other";

interface Credential {
  kind: CredentialKind;
  token: string;
}

/** Log every Nth refusal from a throttled IP (plus the first) so a flood stays a few lines. */
const THROTTLED_LOG_EVERY = 100;
const JWT_SHAPE = /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/;

const sharedThrottle = createApiKeyAuthThrottle();

function credentialOf(req: Request): Credential | null {
  const header = req.headers.get("authorization")?.trim();
  if (!header) return null;
  const bearer = /^Bearer\s+(\S+)$/i.exec(header)?.[1];
  if (!bearer) return { kind: "other", token: header };
  if (bearer.startsWith("pk_user_")) return { kind: "pk_user", token: bearer };
  if (JWT_SHAPE.test(bearer)) return { kind: "jwt", token: bearer };
  return { kind: "other", token: bearer };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function callerIp(req: Request): { ip: string; ipBucket: string } {
  const ip = clientIpFromHeaders((name) => req.headers.get(name));
  return { ip, ipBucket: ipBucketKey(ip) };
}

/** Before authentication: a 429 `Response` if this IP is throttled for this credential, else null. */
export function checkMcpAuthThrottle(req: Request, throttle: ApiKeyAuthThrottle = sharedThrottle): Response | null {
  const credential = credentialOf(req);
  if (!credential || credential.kind === "jwt") return null;

  const { ip, ipBucket } = callerIp(req);
  const keyHash = credential.kind === "pk_user" ? sha256(credential.token) : null;
  const refused = throttle.check(ipBucket, keyHash, Date.now());
  if (!refused) return null;

  if (refused.rejected === 1 || refused.rejected % THROTTLED_LOG_EVERY === 0) {
    logger.warn({
      level: "warn",
      event: "mcp_auth_throttled",
      phase: "rejecting",
      ip,
      ipBucket,
      rejected: refused.rejected,
      retryAfter: refused.retryAfter,
    });
  }
  return new Response(JSON.stringify({ error: "Too many failed authentication attempts" }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(refused.retryAfter) },
  });
}

/** After authentication: count a failed presented credential, or remember a verified `pk_user_*` key. */
export function recordMcpAuthOutcome(
  req: Request,
  status: number,
  throttle: ApiKeyAuthThrottle = sharedThrottle,
): void {
  const credential = credentialOf(req);
  if (!credential) return;

  if (status !== 401) {
    if (credential.kind === "pk_user") throttle.rememberValidKey(sha256(credential.token), Date.now());
    return;
  }

  const { ip, ipBucket } = callerIp(req);
  const fields = { ip, ipBucket, method: req.method, reason: credential.kind };
  if (credential.kind === "jwt") {
    logger.warn({ level: "warn", event: "mcp_auth_failed", ...fields });
    return;
  }

  const { failures, keyFailures, tripped } = throttle.recordFailure(
    ipBucket,
    Date.now(),
    credential.kind === "pk_user",
  );
  logger.warn({ level: "warn", event: "mcp_auth_failed", ...fields, failures, keyFailures });
  if (!tripped) return;
  logger.warn({ level: "warn", event: "mcp_auth_throttled", phase: "tripped", scope: tripped, ...fields });
  captureMessage("api_key_auth_throttled", {
    level: "warning",
    tags: { area: "auth_throttle", surface: "mcp" },
    fingerprint: ["api-key-auth-throttled"],
    extra: { ...fields, failures, keyFailures, scope: tripped },
  });
}
