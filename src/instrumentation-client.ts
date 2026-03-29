// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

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

  // Filter out noisy third-party OneSignal service worker errors that we
  // cannot act on (e.g. browsers blocking cross-origin service workers or
  // redirects on the SDK URL). We still want to capture other
  // SecurityError events.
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

    const parts: string[] = [];

    if (typeof event.message === "string") {
      parts.push(event.message);
    }

    const exceptionValues = event.exception?.values;
    if (Array.isArray(exceptionValues)) {
      for (const value of exceptionValues) {
        if (value && typeof value.value === "string") {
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

    const combined = parts.join(" | ");

    if (combined.includes("OneSignalSDK.sw.js") || combined.includes("OneSignalSDK.page.js")) {
      return null;
    }

    // Filter non-actionable errors
    const ignoredPatterns = [
      "ResizeObserver loop",
      "TokenExpiredError",
      "jwt expired",
      "Session expired",
      "NEXT_NOT_FOUND",
    ];
    if (ignoredPatterns.some((p) => combined.includes(p))) return null;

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

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
