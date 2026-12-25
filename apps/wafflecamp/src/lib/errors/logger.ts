import * as Sentry from "@sentry/nextjs";

import { type AxiomEmitLevel, axiomLogLevel, emitAxiomLog, isAxiomEnabled, passesLevel } from "../axiom/logger";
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

/**
 * Send a line to Axiom. Without Axiom (local dev, previews without AXIOM_TOKEN) the line is mirrored to
 * the console instead, so it does not vanish. Tests stay quiet. Never throws.
 */
function emit(level: AxiomEmitLevel, message: string, fields: Record<string, unknown>) {
  if (isAxiomEnabled()) {
    emitAxiomLog(level, message, fields);
    return;
  }
  if (process.env.NODE_ENV === "test") return;
  // Local dev prints every level, debug included, as next-axiom's local-dev path did. Elsewhere (a
  // preview without the token) the configured level applies.
  const threshold = process.env.NODE_ENV === "development" ? "debug" : axiomLogLevel();
  if (!passesLevel(level, threshold)) return;
  // biome-ignore lint/suspicious/noConsole: mirror for local dev when Axiom is not configured
  console[level](message, fields);
}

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
 * Log an error — always writes to console (the stream `vercel logs` and any log drain read), plus Axiom
 * when configured, plus Sentry in production.
 * Returns the Sentry event id when one was captured (for the crash-report dialog).
 */
export function logError(error: unknown, ctx: LogContext = {}, options: LogErrorOptions = {}): string | undefined {
  const wrapped = toError(error);
  const fields = buildFields(ctx);
  // biome-ignore lint/suspicious/noConsole: intentional — surfaces errors in dev terminal and Vercel runtime logs
  console.error(wrapped.message, fields);
  if (isAxiomEnabled()) emitAxiomLog("error", wrapped.message, fields);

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
  emit("warn", message, buildFields(ctx));
}

/**
 * Log informational message — Axiom only.
 */
export function logInfo(message: string, ctx: LogContext = {}) {
  emit("info", message, buildFields(ctx));
}

/**
 * Log debug-level diagnostics — Axiom only.
 * Use for high-frequency or dev-only logs (middleware, OTP codes).
 */
export function logDebug(message: string, ctx: LogContext = {}) {
  emit("debug", message, buildFields(ctx));
}
