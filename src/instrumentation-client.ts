// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

import { filterClientSentryEvent } from "./lib/sentry-client-before-send";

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
  beforeSend: filterClientSentryEvent,

  // Add optional integrations for additional features
  integrations: [Sentry.replayIntegration(), Sentry.browserTracingIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 0.1,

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
  // Sentry v11 replaced sendDefaultPii with dataCollection and collects cookies,
  // bodies, headers, query data and genAI I/O by default. Keep the v10 restrictive
  // baseline: error reports only need diagnostics, not member data (PLA-1051).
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

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
