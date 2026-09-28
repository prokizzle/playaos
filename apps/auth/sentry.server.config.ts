import * as Sentry from "@sentry/nextjs";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment:
    process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
  integrations: [Sentry.nativeNodeFetchIntegration()],
  tracesSampleRate: 0.1,
  includeLocalVariables: false,
  // Auth surfaces handle credentials. Never attach request bodies, cookies, or IPs.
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
