/**
 * Browser Sentry `beforeSend` filter. Keep in sync with
 * `apps/portal/src/lib/sentry-client-before-send.ts`.
 */

interface StackFrameLike {
  filename?: string;
  abs_path?: string;
}

interface ExceptionValueLike {
  value?: string;
  type?: string;
  stacktrace?: { frames?: StackFrameLike[] };
}

export interface ClientSentryEvent {
  message?: string;
  exception?: { values?: ExceptionValueLike[] };
}

function collectErrorText(event: ClientSentryEvent, hint: unknown): string {
  const parts: string[] = [];

  if (typeof event.message === "string") {
    parts.push(event.message);
  }

  const exceptionValues = event.exception?.values;
  if (Array.isArray(exceptionValues)) {
    for (const value of exceptionValues) {
      if (typeof value.type === "string") {
        parts.push(value.type);
      }
      if (typeof value.value === "string") {
        parts.push(value.value);
      }
    }
  }

  const original = (hint as { originalException?: unknown } | undefined)?.originalException;
  if (typeof original === "string") {
    parts.push(original);
  } else if (original && typeof (original as { message?: unknown }).message === "string") {
    parts.push((original as { message: string }).message);
  }

  return parts.join(" | ");
}

function collectErrorStackText(event: ClientSentryEvent, hint: unknown): string {
  const parts: string[] = [];
  const exceptionValues = event.exception?.values;

  if (Array.isArray(exceptionValues)) {
    for (const value of exceptionValues) {
      const frames = value.stacktrace?.frames ?? [];
      for (const frame of frames) {
        if (typeof frame.filename === "string") {
          parts.push(frame.filename);
        }
        if (typeof frame.abs_path === "string") {
          parts.push(frame.abs_path);
        }
      }
    }
  }

  const synthetic = (hint as { syntheticException?: { stack?: unknown } } | undefined)?.syntheticException;
  if (typeof synthetic?.stack === "string") {
    parts.push(synthetic.stack);
  }

  return parts.join(" | ");
}

function stackLooksLikeBrowserExtension(stackText: string): boolean {
  return (
    stackText.includes("chrome-extension://") ||
    stackText.includes("moz-extension://") ||
    stackText.includes("safari-extension://")
  );
}

function stackLooksLikeAppCode(stackText: string): boolean {
  return (
    stackText.includes("/_next/") ||
    stackText.includes("playaos.app") ||
    stackText.includes("localhost") ||
    stackText.includes("127.0.0.1")
  );
}

const IGNORED_PATTERNS = [
  "ResizeObserver loop",
  "TokenExpiredError",
  "jwt expired",
  "Session expired",
  "NEXT_NOT_FOUND",
  // Instagram/Facebook iOS in-app browsers inject a native-bridge script that
  // throws when `window.webkit.messageHandlers` is missing (PLA-1065).
  "webkit.messageHandlers",
];

export function filterClientSentryEvent<E extends ClientSentryEvent>(event: E, hint?: unknown): E | null {
  const stackText = collectErrorStackText(event, hint);
  if (stackLooksLikeBrowserExtension(stackText)) return null;

  const combined = collectErrorText(event, hint);
  const combinedLower = combined.toLowerCase();

  if (IGNORED_PATTERNS.some((p) => combined.includes(p))) return null;

  if (combinedLower.includes("remoteconfig/fetch-timeout") || combinedLower.includes("remote-config/fetch-timeout")) {
    return null;
  }

  if (
    (combined.includes("parentNode") && combined.includes("Cannot read properties of null")) ||
    (combined.includes("selectNode") && combined.includes("no parent"))
  ) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText) || !stackLooksLikeAppCode(stackText)) {
      return null;
    }
  }

  if ((combined.includes("Load failed") || combinedLower.includes("network error")) && combined.includes("TypeError")) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText) || !stackLooksLikeAppCode(stackText)) {
      return null;
    }
  }

  if (
    combined.includes("Database deleted by request of the user") ||
    (combined.includes("AbortError") && combinedLower.includes("transaction was aborted"))
  ) {
    const stackText = collectErrorStackText(event, hint).trim();
    if (stackText === "" || stackLooksLikeBrowserExtension(stackText)) {
      return null;
    }
  }

  return event;
}
