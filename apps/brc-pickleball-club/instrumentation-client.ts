// Next.js browser instrumentation entrypoint.

import * as Sentry from "@sentry/nextjs";
import { redactSentryRequest } from "./lib/sentry-privacy";

Sentry.init({
  sendDefaultPii: false,
  beforeSend: redactSentryRequest,
  beforeSendTransaction: redactSentryRequest,
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 1.0,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
});
