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
  sendDefaultPii: false,
});
