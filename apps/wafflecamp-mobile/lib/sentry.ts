import * as Sentry from '@sentry/react-native';
import { supabaseIntegration } from '@supabase/sentry-js-integration';
import { SupabaseClient } from '@supabase/supabase-js';
import { isExpectedSentryContext, isExpectedSentryError } from '@/lib/sentry-filters';

export function initSentry() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) {
    // wrap() still expects an initialized SDK. Keep reporting disabled while
    // completing Sentry's lifecycle setup when no DSN is configured.
    Sentry.init({ enabled: false });
    return;
  }

  Sentry.init({
    dsn,
    debug: __DEV__,
    enabled: true,
    tracesSampleRate: 0,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    enableLogs: false,
    beforeBreadcrumb(breadcrumb) {
      // Preserve timing/category without copying console arguments or form data.
      const { category, timestamp, type, level } = breadcrumb;
      return { category, timestamp, type, level };
    },
    beforeSend(event) {
      const errorType = event.exception?.values?.[0]?.type;
      if (errorType === 'ApiRequestContextError' || errorType === 'OfflineReplayContextError') {
        return null;
      }
      const message = event.exception?.values?.[0]?.value ?? event.message ?? '';
      if (typeof message === 'string' && isExpectedSentryError(message)) {
        return null;
      }
      if (isExpectedSentryContext(event.extra?.context)) {
        return null;
      }
      const context = event.extra?.context;
      event.extra =
        typeof context === 'string' && /^[a-z0-9._:-]{1,80}$/i.test(context)
          ? { context }
          : undefined;
      event.user = event.user?.id ? { id: event.user.id } : undefined;
      event.breadcrumbs = event.breadcrumbs?.map(({ category, timestamp, type, level }) => ({
        category,
        timestamp,
        type,
        level,
      }));
      if (event.request) {
        const { method, url } = event.request;
        event.request = { method };
        if (url) {
          try {
            const parsed = new URL(url);
            event.request.url = parsed.origin + parsed.pathname;
          } catch {
            // Malformed/relative URLs may also contain secrets; omit them.
          }
        }
      }
      return event;
    },
    integrations: [
      supabaseIntegration(SupabaseClient, Sentry, {
        tracing: false,
        breadcrumbs: false,
        errors: true,
      }),
    ],
  });
}

export { Sentry };
