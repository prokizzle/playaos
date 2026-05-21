import * as Sentry from "@sentry/nextjs";
import { log } from "next-axiom";

type LogContext = {
  action?: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

function buildFields(ctx: LogContext): Record<string, unknown> {
  return {
    ...(ctx.action && { action: ctx.action }),
    ...(ctx.userId && { userId: ctx.userId }),
    ...ctx.extra,
  };
}

/**
 * Ensure the value passed to Sentry is always a proper Error object.
 * Non-Error values (strings, plain objects, SDK error types) produce
 * cryptic one-character Sentry titles like "e" or "w".
 */
function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  const message = typeof value === "string" ? value : JSON.stringify(value);
  return new Error(message);
}

/**
 * Log an error — always sends to Axiom, plus Sentry in production.
 */
export function logError(error: unknown, ctx: LogContext = {}) {
  const wrapped = toError(error);
  log.error(wrapped.message, buildFields(ctx));

  if (process.env.NODE_ENV === "production") {
    Sentry.captureException(wrapped, {
      tags: ctx.action ? { action: ctx.action } : undefined,
      user: ctx.userId ? { id: ctx.userId } : undefined,
      extra: { ...ctx.extra, originalError: error },
    });
  }
}

/**
 * Log a warning — Axiom only (no Sentry noise for warnings).
 */
export function logWarning(message: string, ctx: LogContext = {}) {
  log.warn(message, buildFields(ctx));
}

/**
 * Log informational message — Axiom only.
 */
export function logInfo(message: string, ctx: LogContext = {}) {
  log.info(message, buildFields(ctx));
}

/**
 * Log debug-level diagnostics — Axiom only.
 * Use for high-frequency or dev-only logs (middleware, OTP codes).
 */
export function logDebug(message: string, ctx: LogContext = {}) {
  log.debug(message, buildFields(ctx));
}
