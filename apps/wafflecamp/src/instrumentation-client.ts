// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { supabaseIntegration } from "@supabase/sentry-js-integration";
import { SupabaseClient } from "@supabase/supabase-js";

import { filterClientSentryEvent } from "@/lib/errors/sentry-client-filter";
import { getSupabaseUrl } from "@/lib/supabase/env";

const supabaseUrl = getSupabaseUrl();

Sentry.init({
  dsn: "https://examplePublicKey@o0.ingest.us.sentry.io/0",

  // Only send errors to Sentry in production
  enabled: process.env.NODE_ENV === "production",

  // Tag events with environment for filtering (e.g. preview, staging, production)
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "production",

  // Ignore noisy React hydration mismatch errors that are generally not actionable
  // and often caused by browser extensions or transient client-only differences.
  ignoreErrors: ["Hydration Error"],

  // Filter out noisy third-party OneSignal service worker errors that we
  // cannot act on (e.g. browsers blocking cross-origin service workers or
  // redirects on the SDK URL). We still want to capture other
  // SecurityError events.
  beforeSend: filterClientSentryEvent,

  // Add optional integrations for additional features
  integrations: [
    // User Feedback widget. Not auto-injected: SentryFeedbackWidget mounts it for
    // signed-in members only, on desktop (the parity of the Userback widget it replaced).
    Sentry.feedbackIntegration({ autoInject: false, colorScheme: "system", showBranding: false }),
    // Supabase integration for monitoring Supabase client operations
    supabaseIntegration(SupabaseClient, Sentry, {
      tracing: true,
      breadcrumbs: true,
      errors: true,
    }),
    // Filter out Supabase requests from browser tracing to avoid duplicates
    Sentry.browserTracingIntegration({
      shouldCreateSpanForRequest: (url) => !(supabaseUrl && url.startsWith(`${supabaseUrl}/rest`)),
    }),
  ],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,
  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Session Replay is disabled, including recordings triggered by errors.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
