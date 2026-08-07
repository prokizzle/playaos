// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

interface StackFrameLike {
  filename?: string;
  abs_path?: string;
}

interface ExceptionValueLike {
  value?: string;
  type?: string;
  stacktrace?: { frames?: StackFrameLike[] };
}

interface EventLike {
  message?: string;
  exception?: { values?: ExceptionValueLike[] };
}

function collectErrorText(event: EventLike, hint: unknown): string {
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

function collectErrorStackText(event: EventLike, hint: unknown): string {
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

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,

  // Only send errors to Sentry in production
  enabled: process.env.NODE_ENV === "production",

  // Tag events with environment for filtering (e.g. preview, staging, production)
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "production",

  // Ignore noisy React hydration mismatch errors that are generally not actionable
  // and often caused by browser extensions or transient client-only differences.
  // These surface in Sentry as a plain "Hydration Error" message.
  ignoreErrors: ["Hydration Error"],

  // Drop noisy, non-actionable third-party / browser errors before they reach Sentry.
  beforeSend(event, hint) {
    // Filter browser extension errors
    const frames = event.exception?.values?.[0]?.stacktrace?.frames ?? [];
    const isExtension = frames.some(
      (f) =>
        f.filename?.startsWith("chrome-extension://") ||
        f.filename?.startsWith("moz-extension://") ||
        f.filename?.startsWith("safari-extension://"),
    );
    if (isExtension) return null;

    const combined = collectErrorText(event, hint);
    const combinedLower = combined.toLowerCase();

    // Filter non-actionable errors
    const ignoredPatterns = [
      "ResizeObserver loop",
      "TokenExpiredError",
      "jwt expired",
      "Session expired",
      "NEXT_NOT_FOUND",
    ];
    if (ignoredPatterns.some((p) => combined.includes(p))) return null;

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

    if (
      (combined.includes("Load failed") || combinedLower.includes("network error")) &&
      combined.includes("TypeError")
    ) {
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
  },

  // Add optional integrations for additional features
  integrations: [Sentry.replayIntegration(), Sentry.browserTracingIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 0.1,
  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Define how likely Replay events are sampled.
  // This sets the sample rate to be 10%. You may want this to be 100% while
  // in development and sample at a lower rate in production
  replaysSessionSampleRate: 0.1,

  // Define how likely Replay events are sampled when an error occurs.
  replaysOnErrorSampleRate: 1.0,

  // false, matching sentry.server.config.ts, sentry.edge.config.ts and apps/auth. The browser
  // SDK is the one that would attach a real person's IP and user context to every event, so
  // leaving it true here while the server was false disclosed MORE from the client than the
  // server — and contradicted the privacy policy's commitment to share only diagnostic data
  // with error-monitoring providers (PLA-1051).
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: false,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
