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
import * as Sentry from "@sentry/node";

import { logger } from "./logger";

let initialized = false;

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
export function captureException(err: unknown, extra?: Record<string, unknown>, tags?: Record<string, string>): void {
  if (!initialized) return;
  try {
    Sentry.captureException(err, {
      ...(extra ? { extra } : {}),
      ...(tags ? { tags } : {}),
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
