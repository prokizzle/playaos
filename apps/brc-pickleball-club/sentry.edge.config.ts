// Edge runtime Sentry init. Kept minimal — no edge code today, but Next
// loads this file regardless when middleware or edge routes exist later.

import * as Sentry from "@sentry/nextjs";
import { redactSentryRequest } from "./lib/sentry-privacy";

Sentry.init({
  sendDefaultPii: false,
  beforeSend: redactSentryRequest,
  beforeSendTransaction: redactSentryRequest,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 1.0,
  environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
});
