/**
 * Local copy of `@playa-os/portal-infra/axiom/route` (ADR-137). Camp websites consume only public
 * `@playaos/*` contracts, never internal `@playa-os/*` packages, so the Axiom wiring is duplicated here.
 * Keep the two copies in step.
 */
/**
 * `POST /api/axiom` — the browser-to-Axiom proxy (ADR-137). Re-export from an app's
 * `src/app/api/axiom/route.ts` as `export const POST = axiomProxyRoute;`.
 *
 * Browser logs are posted here by `ProxyTransport` so the ingest token stays on the server.
 * Replaces `@axiomhq/nextjs`'s `createProxyRouteHandler`, which reads an unbounded body and forwards
 * whatever it gets. This one:
 * - rate-limits each client IP (per instance; see `RATE_LIMIT_MAX`),
 * - stops reading the body past `MAX_PROXY_BODY_BYTES`, even without a `content-length` header,
 * - accepts only an array of objects, keeps at most `MAX_EVENTS_PER_BATCH` of them and only the keys the
 *   Axiom browser SDKs send,
 * - redacts secrets, and stamps `source` so a client cannot pose as server logs.
 * When Axiom is disabled it answers 204 and drops the batch without reading it.
 */
import type { Logger } from "@axiomhq/logging";

import { axiomLogger, isAxiomEnabled } from "./logger";
import { redactSecrets } from "./redact";

/** ProxyTransport flushes every 2 s; a batch of 100 events fits easily in 64 KiB. */
export const MAX_PROXY_BODY_BYTES = 64 * 1024;
export const MAX_EVENTS_PER_BATCH = 100;

/**
 * Batches per IP per window. A tab flushes at most every 2 s (30 a minute); the headroom covers several
 * tabs behind one NAT. The store is per serverless instance, so the global ceiling scales with instance
 * count — enough to stop one client from flooding the Axiom quota, not a strict global limit.
 */
export const RATE_LIMIT_MAX = 120;
export const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_KEYS = 10_000;

/** Top-level keys sent by `Logger` (browser logs) and `@axiomhq/react` (web vitals). Everything else is dropped. */
const ALLOWED_EVENT_KEYS = ["_time", "level", "message", "fields", "@app", "webVital", "path"] as const;
const LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);
const WEB_VITAL_SOURCE = "web-vital";
const BROWSER_SOURCE = "browser-log";

export interface AxiomProxyRouteOptions {
  enabled?: boolean;
  logger?: Logger;
  /** Test seam: clock for the rate limiter. */
  now?: () => number;
}

interface RateWindow {
  count: number;
  resetAt: number;
}

function empty(status: number, headers?: Record<string, string>): Response {
  return new Response(null, { status, headers });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Fixed-window counter per key. Returns the seconds to wait when the key is over its limit, else null. */
function createRateLimiter(now: () => number) {
  const windows = new Map<string, RateWindow>();
  return (key: string): number | null => {
    const time = now();
    const current = windows.get(key);
    if (!current || current.resetAt <= time) {
      if (windows.size >= RATE_LIMIT_MAX_KEYS) {
        for (const [staleKey, window] of windows) if (window.resetAt <= time) windows.delete(staleKey);
        // Still full of live windows: start over rather than grow without bound.
        if (windows.size >= RATE_LIMIT_MAX_KEYS) windows.clear();
      }
      windows.set(key, { count: 1, resetAt: time + RATE_LIMIT_WINDOW_MS });
      return null;
    }
    if (current.count >= RATE_LIMIT_MAX) return Math.max(1, Math.ceil((current.resetAt - time) / 1000));
    current.count += 1;
    return null;
  };
}

/** Read the body as a stream and give up once it passes the cap. Returns null when it is too large. */
async function readBoundedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_PROXY_BODY_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_PROXY_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Keep only the keys the browser SDKs send, with a valid level, and stamp the source server-side. */
function sanitizeEvent(event: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const key of ALLOWED_EVENT_KEYS) {
    if (key in event) kept[key] = event[key];
  }
  if ("level" in kept && !(typeof kept.level === "string" && LOG_LEVELS.has(kept.level))) kept.level = "info";
  if ("message" in kept && typeof kept.message !== "string") kept.message = String(kept.message);
  const source = event.source === WEB_VITAL_SOURCE ? WEB_VITAL_SOURCE : BROWSER_SOURCE;
  return { ...redactSecrets(kept), source };
}

export function createAxiomProxyRoute(options: AxiomProxyRouteOptions = {}) {
  const enabled = options.enabled ?? isAxiomEnabled();
  const logger = options.logger ?? axiomLogger;
  const overLimit = createRateLimiter(options.now ?? Date.now);

  return async (request: Request): Promise<Response> => {
    if (!enabled) return empty(204);

    const retryAfter = overLimit(clientIp(request));
    if (retryAfter !== null) return empty(429, { "retry-after": String(retryAfter) });

    let body: string | null;
    try {
      body = await readBoundedBody(request);
    } catch {
      return empty(400);
    }
    if (body === null) return empty(413);

    let events: unknown;
    try {
      events = JSON.parse(body);
    } catch {
      return empty(400);
    }
    if (!Array.isArray(events)) return empty(400);

    for (const event of events.slice(0, MAX_EVENTS_PER_BATCH)) {
      if (!isRecord(event)) continue;
      logger.raw(sanitizeEvent(event));
    }

    try {
      await logger.flush();
    } catch {
      // Delivery is best effort; the browser has nothing useful to do with a failure.
    }
    return empty(204);
  };
}

/** Handler bound to the shared server logger. */
export const axiomProxyRoute = createAxiomProxyRoute();
