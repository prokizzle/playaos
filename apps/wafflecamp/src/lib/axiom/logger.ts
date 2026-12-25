/**
 * Local copy of `@playa-os/portal-infra/axiom/logger` (ADR-137). Camp websites consume only public
 * `@playaos/*` contracts, never internal `@playa-os/*` packages, so the Axiom wiring is duplicated here.
 * Keep the two copies in step.
 */
/**
 * Isomorphic Axiom logger built on `@axiomhq/nextjs` (ADR-137; replaces the deprecated `next-axiom`).
 *
 * This module is imported by the shared error logger, which runs in server code *and* in ~130 client
 * components. So it imports only browser-safe entry points: `@axiomhq/logging`, `@axiomhq/js` and
 * `@axiomhq/nextjs/client`. The `@axiomhq/nextjs` server entry creates an `AsyncLocalStorage` at module
 * load and would crash a client bundle.
 *
 * - Server, with `AXIOM_TOKEN` + `AXIOM_DATASET`: events go straight to Axiom through `@axiomhq/js`.
 * - Browser, with `NEXT_PUBLIC_AXIOM_ENABLED=true`: events go to the app's `/api/axiom` proxy route,
 *   which holds the token.
 * - Anything else (local dev, tests, previews without the env): a no-op transport. No Axiom client is
 *   built, nothing is sent, nothing is printed, nothing throws.
 *
 * Logging never blocks or fails the caller. `emitAxiomLog` swallows every error, and on the server the
 * flush is handed to the platform's `waitUntil` instead of being awaited.
 */
import { AxiomWithoutBatching } from "@axiomhq/js";
import {
  AxiomJSTransport,
  type Formatter,
  type LogEvent,
  Logger,
  LogLevelValue,
  ProxyTransport,
  type Transport,
} from "@axiomhq/logging";
import { nextJsFormatters } from "@axiomhq/nextjs/client";

import {
  type AxiomBrowserConfig,
  type AxiomLogLevel,
  type AxiomServerConfig,
  readBrowserConfig,
  readServerConfig,
} from "./config";
import { redactSecrets, redactString } from "./redact";

export const AXIOM_PROXY_PATH = "/api/axiom";

export type AxiomRuntime = "server" | "browser";
export type AxiomEmitLevel = Exclude<AxiomLogLevel, "off">;

/** Satisfies `Logger`'s non-empty transport tuple when Axiom is not configured. */
const noopTransport: Transport = {
  log: () => undefined,
  flush: () => undefined,
};

const redactFormatter: Formatter = (event: LogEvent) => ({
  ...event,
  message: typeof event.message === "string" ? redactString(event.message) : event.message,
  fields: redactSecrets(event.fields),
});

type Env = Record<string, string | undefined>;

/**
 * Server events carry the deployment they came from, as `next-axiom` did. `@axiomhq/nextjs`'s own
 * `serverContextFieldsFormatter` is not usable here (it lives in the server entry; see the header).
 * Returns null off Vercel, so local runs add nothing.
 */
export function vercelContext(env: Env = process.env): Record<string, string> | null {
  const context = {
    ...(env.VERCEL_ENV && { environment: env.VERCEL_ENV }),
    ...(env.VERCEL_REGION && { region: env.VERCEL_REGION }),
    ...(env.VERCEL_DEPLOYMENT_ID && { deploymentId: env.VERCEL_DEPLOYMENT_ID }),
  };
  return Object.keys(context).length > 0 ? context : null;
}

function vercelContextFormatter(context: Record<string, string>): Formatter {
  return (event: LogEvent) => ({ ...event, vercel: context });
}

export interface CreateAxiomLoggerOptions {
  runtime: AxiomRuntime;
  server?: AxiomServerConfig;
  browser?: AxiomBrowserConfig;
  /** Test seam: replaces the real transport when Axiom is enabled. */
  transport?: Transport;
  /** Test seam: deployment fields stamped on server events. Defaults to `vercelContext()`; null disables. */
  vercel?: Record<string, string> | null;
}

export interface AxiomLoggerHandle {
  logger: Logger;
  enabled: boolean;
  logLevel: AxiomLogLevel;
  runtime: AxiomRuntime;
}

function reportIngestFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  // biome-ignore lint/suspicious/noConsole: the logging pipeline itself failed; console is the only sink left
  console.warn(`[axiom] ingest failed: ${message}`);
}

/**
 * `Logger` stores its `logLevel` but does not filter on it; only some transports do. Filter once here so
 * every transport, including the test seam, sees the same events.
 */
function withLevelFilter(transport: Transport, threshold: AxiomLogLevel): Transport {
  return {
    log: (logs) => {
      const kept = logs.filter((event) => passesLevel((event?.level ?? "info") as AxiomEmitLevel, threshold));
      if (kept.length > 0) return transport.log(kept);
    },
    flush: () => transport.flush(),
    appendAxiomClient: (client) => transport.appendAxiomClient?.(client),
  };
}

function serverTransport(config: AxiomServerConfig): Transport {
  const axiom = new AxiomWithoutBatching({
    token: config.token ?? "",
    ...(config.edge && { edge: config.edge }),
    onError: reportIngestFailure,
  });
  return new AxiomJSTransport({ axiom, dataset: config.dataset ?? "", logLevel: config.logLevel });
}

export function createAxiomLogger(options: CreateAxiomLoggerOptions): AxiomLoggerHandle {
  const { runtime } = options;
  const config =
    runtime === "server" ? (options.server ?? readServerConfig()) : (options.browser ?? readBrowserConfig());

  let transport = noopTransport;
  if (config.enabled) {
    if (options.transport) {
      transport = options.transport;
    } else if (runtime === "server") {
      transport = serverTransport(config as AxiomServerConfig);
    } else {
      transport = new ProxyTransport({ url: AXIOM_PROXY_PATH, autoFlush: true, logLevel: config.logLevel });
    }
  }

  const vercel = runtime === "server" ? (options.vercel === undefined ? vercelContext() : options.vercel) : null;
  const logger = new Logger({
    transports: [config.enabled ? withLevelFilter(transport, config.logLevel) : transport],
    logLevel: config.logLevel,
    formatters: [...nextJsFormatters, ...(vercel ? [vercelContextFormatter(vercel)] : []), redactFormatter],
  });
  return { logger, enabled: config.enabled, logLevel: config.logLevel, runtime };
}

// Read through globalThis so packages compiled without the DOM lib (e.g. @playa-os/db) still typecheck.
const isBrowser = typeof (globalThis as { window?: unknown }).window !== "undefined";
const defaultHandle = createAxiomLogger({ runtime: isBrowser ? "browser" : "server" });

/** The process-wide logger. Prefer `emitAxiomLog`, which never throws. */
export const axiomLogger = defaultHandle.logger;

export function isAxiomEnabled(): boolean {
  return defaultHandle.enabled;
}

export function axiomLogLevel(): AxiomLogLevel {
  return defaultHandle.logLevel;
}

/** True when `level` passes `threshold` (e.g. `warn` passes `info`; `debug` does not). */
export function passesLevel(level: AxiomEmitLevel, threshold: AxiomLogLevel): boolean {
  return LogLevelValue[level] >= LogLevelValue[threshold];
}

interface WaitUntilContext {
  waitUntil?: (promise: Promise<unknown>) => void;
}

/**
 * Request-context globals that expose `waitUntil`, in lookup order:
 * - `@vercel/request-context`: set by the Vercel runtime for Node and edge functions. This is exactly what
 *   `@vercel/functions`' `waitUntil` reads. That package is not imported because its root entry also
 *   loads its cache and database helpers, and this module ships in client bundles.
 * - `@next/request-context`: set by Next itself (`next start` and other self-hosted servers); the same
 *   context `after()` uses.
 * `next/server`'s `after()` is not called directly: it throws outside a request scope, and this module
 * also runs in the browser.
 */
export const REQUEST_CONTEXT_SYMBOLS = [Symbol.for("@vercel/request-context"), Symbol.for("@next/request-context")];

/**
 * Hand `promise` to the first available `waitUntil`. Returns false when none exists; the promise then
 * still runs, unawaited, which is safe on a long-lived server and best effort elsewhere.
 */
export function platformWaitUntil(promise: Promise<unknown>): boolean {
  const scope = globalThis as Record<symbol, { get?: () => WaitUntilContext | undefined } | undefined>;
  for (const symbol of REQUEST_CONTEXT_SYMBOLS) {
    const waitUntil = scope[symbol]?.get?.()?.waitUntil;
    if (typeof waitUntil === "function") {
      waitUntil(promise);
      return true;
    }
  }
  return false;
}

/** Flush in the background without delaying the response. No-op when Axiom is disabled. */
export function scheduleAxiomFlush(handle: Pick<AxiomLoggerHandle, "logger" | "enabled" | "runtime"> = defaultHandle) {
  // Browser: ProxyTransport auto-flushes on a timer. Disabled: nothing to send.
  if (!handle.enabled || handle.runtime !== "server") return;
  const flushing = handle.logger.flush().catch(reportIngestFailure);
  platformWaitUntil(flushing);
}

/**
 * Send one log line to Axiom. Never throws and never blocks: fields are redacted (which also breaks
 * circular references), and any error inside the SDK is dropped so logging cannot fail a request.
 */
export function emitAxiomLog(
  level: AxiomEmitLevel,
  message: string,
  fields: Record<string, unknown> = {},
  logger: Logger = defaultHandle.logger,
) {
  try {
    logger.log(level, redactString(message), redactSecrets(fields));
    if (logger === defaultHandle.logger) scheduleAxiomFlush();
  } catch {
    // Intentionally empty: a logging failure must never surface to the caller.
  }
}
