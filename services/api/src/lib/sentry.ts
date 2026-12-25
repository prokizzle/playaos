/**
 * Sentry initialization for the API service.
 *
 * Initializes on module import (gated on SENTRY_DSN — no-op if absent so
 * preview/local environments don't fail or emit). Imported once from
 * handler-entry.ts at function cold start so every subsequent module that
 * calls captureException() participates in the same Sentry client.
 *
 * Sentry is marked `external` in tsup.config.ts because @sentry/node ships
 * native deps; let Vercel install it via npm rather than bundling it.
 */

import type { Event } from "@sentry/node";
import * as Sentry from "@sentry/node";

import { logger } from "./logger";

let initialized = false;

/**
 * Request headers that carry credentials: `Authorization` holds `/api/v1` API keys and the
 * scheduled job key, `x-signing-token` proves an embed application (playa-0i3qp.11.75), and the
 * other two are shared secrets. Sentry copies every request header onto
 * an error event and removes only cookies and IP headers itself (`extractNormalizedRequestData` in
 * @sentry/core), so these are dropped before an event is sent.
 */
const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "x-camp-key",
  "x-signing-token",
  "x-supabase-webhook-secret",
]);

function headerEntries(headers: NonNullable<Event["request"]>["headers"]): [string, string][] {
  if (!headers) return [];
  // Sentry may pass headers as a plain object or as an array of [name, value] tuples.
  if (Array.isArray(headers)) {
    return headers.filter((entry): entry is [string, string] => Array.isArray(entry) && entry.length >= 2);
  }
  return Object.entries(headers).map(([name, value]) => [name, String(value)]);
}

/** `beforeSend` / `beforeSendTransaction`: removes credential headers from the event's request. */
export function scrubSensitiveHeaders<T extends Event>(event: T): T {
  const headers = event.request?.headers;
  if (event.request && headers) {
    event.request.headers = Object.fromEntries(
      headerEntries(headers).filter(([name]) => !SENSITIVE_HEADERS.has(name.toLowerCase())),
    );
  }
  return event;
}

// Resolve environment + release across deploy targets. Vercel injects
// VERCEL_ENV/VERCEL_GIT_COMMIT_SHA; Railway/Docker/`pnpm start` don't, so
// fall back to NODE_ENV for env and RAILWAY_GIT_COMMIT_SHA / GIT_COMMIT_SHA
// for the release tag. Without these fallbacks every Railway error was
// tagged `environment: "development"` and `release: undefined`, making
// production issues impossible to triage from Sentry.
function resolveEnvironment(): string {
  if (process.env.VERCEL_ENV) return process.env.VERCEL_ENV;
  if (process.env.NODE_ENV === "production") return "production";
  return process.env.NODE_ENV || "development";
}

function resolveRelease(): string | undefined {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.RAILWAY_GIT_COMMIT_SHA ||
    process.env.GIT_COMMIT_SHA ||
    process.env.APP_VERSION ||
    undefined
  );
}

if (process.env.SENTRY_DSN) {
  try {
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      tracesSampleRate: 0.1,
      release: resolveRelease(),
      environment: resolveEnvironment(),
      beforeSend: scrubSensitiveHeaders,
      beforeSendTransaction: scrubSensitiveHeaders,
      // Sentry v11 collects cookies, bodies, headers, query data, and genAI I/O
      // by default (sendDefaultPii no longer controls it). Keep the v10
      // restrictive baseline for a service that handles API keys and member data.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: {
          request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
          response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        },
        httpBodies: [],
        urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        genAI: { inputs: false, outputs: false },
        databaseQueryData: false,
        graphQL: { document: false, variables: false },
      },
    });
    initialized = true;
  } catch (err) {
    // Never let Sentry init crash the function. Surface to stderr only.
    logger.error({
      level: "error",
      event: "sentry_init_failed",
      errorName: err instanceof Error ? err.name : typeof err,
      error: err instanceof Error ? err.message : String(err),
      errorStack: err instanceof Error ? err.stack : undefined,
    });
  }
}

/**
 * Capture an exception in Sentry with optional structured extras (requestId,
 * method, path, etc.). No-ops when SENTRY_DSN is unset so unit tests and
 * local dev don't need a real DSN.
 */
export function captureException(
  err: unknown,
  extra?: Record<string, unknown>,
  tags?: Record<string, string>,
  fingerprint?: string[],
): void {
  if (!initialized) return;
  try {
    Sentry.captureException(err, {
      ...(extra ? { extra } : {}),
      ...(tags ? { tags } : {}),
      ...(fingerprint ? { fingerprint } : {}),
    });
  } catch {
    // Swallow — observability must never break the request path.
  }
}

/**
 * Capture a message (cron/ops alerts) in Sentry. No-ops when SENTRY_DSN is unset.
 * Use `fingerprint` to collapse recurring per-camp / per-provider warnings.
 */
export function captureMessage(
  message: string,
  options?: {
    level?: "info" | "warning" | "error";
    extra?: Record<string, unknown>;
    tags?: Record<string, string>;
    fingerprint?: string[];
  },
): void {
  if (!initialized) return;
  try {
    Sentry.captureMessage(message, {
      level: options?.level ?? "warning",
      ...(options?.extra ? { extra: options.extra } : {}),
      ...(options?.tags ? { tags: options.tags } : {}),
      ...(options?.fingerprint ? { fingerprint: options.fingerprint } : {}),
    });
  } catch {
    // Swallow — observability must never break the request path.
  }
}

/**
 * Add a Sentry breadcrumb (PLA-993 bm-ingest). No-ops when SENTRY_DSN is unset.
 */
export function addBreadcrumb(breadcrumb: {
  category?: string;
  message: string;
  level?: "info" | "warning" | "error";
  data?: Record<string, unknown>;
}): void {
  if (!initialized) return;
  try {
    Sentry.addBreadcrumb({
      category: breadcrumb.category,
      message: breadcrumb.message,
      level: breadcrumb.level,
      data: breadcrumb.data,
    });
  } catch {
    // Swallow — observability must never break the request path.
  }
}

/**
 * Flush pending Sentry events. Call before `process.exit` so SIGTERM /
 * graceful restarts don't drop the last in-flight error events. No-ops
 * when SENTRY_DSN is unset. The timeout (ms) caps how long we wait —
 * default 2s matches Sentry's recommendation for serverless/short-lived
 * processes.
 */
export async function flush(timeoutMs = 2000): Promise<void> {
  if (!initialized) return;
  try {
    await Sentry.flush(timeoutMs);
  } catch {
    // Swallow — never block shutdown on Sentry.
  }
}
