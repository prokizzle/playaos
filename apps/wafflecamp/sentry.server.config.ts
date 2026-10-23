// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import { supabaseIntegration } from "@supabase/sentry-js-integration";
import { SupabaseClient } from "@supabase/supabase-js";

import { isStaleServerActionEvent } from "./src/lib/errors/stale-server-action";
import { getSupabaseUrl } from "./src/lib/supabase/env";

// Do not throw here: instrumentation.ts loads this file; if it throws, Sentry never inits and onRequestError never runs, so 500s are never sent to Sentry.
const supabaseUrl = getSupabaseUrl();

Sentry.init({
  dsn: "https://examplePublicKey@o0.ingest.us.sentry.io/0",

  // Only send errors to Sentry in production
  enabled: process.env.NODE_ENV === "production",

  // Tag events with environment for filtering (e.g. preview, staging, production)
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || "production",

  /**
   * Drop Next.js' stale-server-action failure (WAFFLES-ADMIN-99, reported as the
   * "WaffleCamp Web Number of Errors" metric issue WAFFLES-ADMIN-30).
   *
   * instrumentation.ts routes every server error through `captureRequestError`, so a
   * browser still holding a pre-deploy page that POSTs a Server Action ID the running
   * build no longer has lands here as `handled: false`. It is framework deployment
   * skew — every frame is Next.js internals — and the client already self-heals:
   * GlobalErrorHandlers reloads the page once on the same error and pulls the fresh
   * bundle (WAFW-440). Capturing it only inflated the project-wide error count, which
   * is what tripped the alert. Genuine server errors are untouched.
   */
  beforeSend(event, hint) {
    return isStaleServerActionEvent(event, hint) ? null : event;
  },

  integrations: [
    // Supabase integration for monitoring Supabase client operations
    supabaseIntegration(SupabaseClient, Sentry, {
      tracing: true,
      breadcrumbs: true,
      errors: true,
    }),
    // Filter out Supabase requests from Node fetch tracing to avoid duplicates
    Sentry.nativeNodeFetchIntegration({
      ignoreOutgoingRequests: (url) => (supabaseUrl ? url.startsWith(`${supabaseUrl}/rest`) : false),
    }),
  ],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Enable sending user PII (Personally Identifiable Information)
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/configuration/options/#sendDefaultPii
  sendDefaultPii: true,
});
