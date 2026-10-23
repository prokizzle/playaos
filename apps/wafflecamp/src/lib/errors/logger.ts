import * as Sentry from "@sentry/nextjs";
import { log as axiomLog } from "next-axiom";

import { filterClientSentryEvent } from "./sentry-client-filter";

type LogContext = {
  action?: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

type LogErrorOptions = {
  captureSentry?: boolean;
};

function buildFields(ctx: LogContext): Record<string, unknown> {
  return {
    ...(ctx.action && { action: ctx.action }),
    ...(ctx.userId && { userId: ctx.userId }),
    ...ctx.extra,
  };
}

// Skip Axiom in local dev — no token available and it spams "Failed to fetch" errors.
const IS_LOCAL_DEV = process.env.NODE_ENV === "development";
// biome-ignore lint/suspicious/noConsole: intentional dev fallback — no Axiom token locally
const devLog = { error: console.error, warn: console.warn, info: console.info, debug: console.debug };
const log = IS_LOCAL_DEV ? devLog : axiomLog;

/**
 * Ensure the value passed to Sentry is always a proper Error object.
 * Non-Error values (strings, plain objects, SDK error types) produce
 * cryptic one-character Sentry titles like "e" or "w".
 */
function toError(value: unknown): Error {
  if (value instanceof Error) return value;

  // Cross-realm Error objects (e.g. from Safari extensions): instanceof fails
  // because the object comes from a different JS realm, and JSON.stringify
  // returns "{}" because message/stack are non-enumerable. The internal class
  // still reads as Error across realms, which is what distinguishes these from
  // an ordinary object that merely happens to carry a message — a Supabase
  // error like { code: "PGRST301", message: "JWT expired" } must keep going
  // through JSON.stringify so the code survives into Sentry.
  if (Object.prototype.toString.call(value) === "[object Error]") {
    const source = value as { message?: unknown; stack?: unknown };
    const error = new Error(typeof source.message === "string" ? source.message : "Unknown error");
    if (typeof source.stack === "string") {
      error.stack = source.stack;
    }
    return error;
  }

  const message = typeof value === "string" ? value : JSON.stringify(value);
  return new Error(message);
}

/**
 * Log an error — always sends to Axiom, plus Sentry in production.
 * Returns the Sentry event id when one was captured (for the crash-report dialog).
 */
export function logError(error: unknown, ctx: LogContext = {}, options: LogErrorOptions = {}): string | undefined {
  const wrapped = toError(error);
  log.error(wrapped.message, buildFields(ctx));

  if (process.env.NODE_ENV === "production" && options.captureSentry !== false) {
    if (
      typeof window !== "undefined" &&
      !filterClientSentryEvent(
        {
          type: undefined,
          exception: { values: [{ type: wrapped.name, value: wrapped.message }] },
          extra: { originalError: error },
        },
        { originalException: wrapped },
      )
    )
      return undefined;
    return Sentry.captureException(wrapped, {
      tags: ctx.action ? { action: ctx.action } : undefined,
      user: ctx.userId ? { id: ctx.userId } : undefined,
      extra: { ...ctx.extra, originalError: error },
    });
  }
  return undefined;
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
