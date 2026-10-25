// Initialized on the Node.js runtime via instrumentation.ts.
// When NEXT_PUBLIC_SENTRY_DSN is unset, init() is a silent no-op so
// local dev runs without a Sentry account.

import * as Sentry from "@sentry/nextjs";
import { redactSentryRequest } from "./lib/sentry-privacy";

Sentry.init({
  sendDefaultPii: false,
  beforeSend: redactSentryRequest,
  beforeSendTransaction: redactSentryRequest,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  // Adjust before scaling: 1.0 is fine for low-traffic landing pages,
  // dial down once campers start applying.
  tracesSampleRate: 1.0,
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
});
