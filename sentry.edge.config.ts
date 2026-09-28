// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.SENTRY_DSN,

  // Only send errors to Sentry in production
  enabled: process.env.NODE_ENV === "production",

  // Tag events with environment for filtering (e.g. preview, staging, production)
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "production",

  integrations: [Sentry.winterCGFetchIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 0.1,

  // Enable sending user PII (Personally Identifiable Information)
  // false, matching apps/auth. Error reports do not need member names, emails or
  // emergency contacts to be actionable, and the privacy policy commits to sharing only
  // diagnostic data with error-monitoring providers (PLA-1051).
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
