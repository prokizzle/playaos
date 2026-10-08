import * as Sentry from "@sentry/nextjs";

import { filterClientSentryEvent } from "./lib/sentry-client-before-send";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NEXT_PUBLIC_VERCEL_ENV ?? "development",
  tracesSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  replaysSessionSampleRate: 0.1,
  integrations: [
    Sentry.replayIntegration(),
    // User Feedback widget (floating "Report a Bug" button). Name and email are not
    // prefilled: dataCollection.userInfo is off, so the scope carries no user (PLA-1051).
    Sentry.feedbackIntegration({ colorScheme: "system", showBranding: false }),
  ],
  beforeSend: filterClientSentryEvent,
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
