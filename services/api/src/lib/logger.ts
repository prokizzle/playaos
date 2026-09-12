/**
 * Centralized structured-log sink for services/api (PLA-912).
 *
 * The ONLY place in the service that calls `console.*`. Every request, error,
 * and domain log line is emitted here as a single JSON line, routed to the
 * console method the call site chose: `info` → stdout, `warn` / `error` →
 * stderr. Call sites build a `{ level, event?, ...fields }` object and hand it
 * to the matching `logger.<method>` — the object's `level`/`event` are metadata
 * for log-search; the method chosen is what picks the stream.
 *
 * Swapping the transport (pino, OpenTelemetry, a batching HTTP sink, …) is a
 * one-file change here; no call site needs to touch `console` directly.
 */
export type LogLevel = "info" | "warn" | "error";

function write(level: LogLevel, line: object): void {
  let message: string | undefined;
  let failure: string | undefined;
  try {
    message = JSON.stringify(line);
    // JSON.stringify returns undefined for a non-serializable top-level value
    // (a function/symbol slipped past the `object` type) — treat as a failure.
    if (typeof message !== "string") failure = "payload is not JSON-serializable";
  } catch (err) {
    // A bad payload (circular ref, BigInt, …) must never throw — this runs in the
    // request logger's finally block and error paths, where logging must not
    // break request handling.
    failure = err instanceof Error ? err.message : String(err);
  }

  if (failure !== undefined) {
    // Serialize failure is itself an error condition — emit to stderr regardless
    // of the caller's `level` so it surfaces in error-only streams.
    // biome-ignore lint/suspicious/noConsole: the centralized structured-log sink (PLA-912)
    console.error(JSON.stringify({ level: "error", event: "log_serialize_failed", error: failure }));
    return;
  }

  // biome-ignore lint/suspicious/noConsole: the centralized structured-log sink (PLA-912)
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  sink(message);
}

export const logger = {
  /** Info-level record → stdout. The line's own `level` field is preserved as-is. */
  info: (line: object): void => write("info", line),
  /** Warning → stderr. */
  warn: (line: object): void => write("warn", line),
  /** Error → stderr. */
  error: (line: object): void => write("error", line),
};
