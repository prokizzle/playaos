/**
 * Web stub for Sentry — prevents @sentry/react-native from loading during SSR.
 * Must export every Sentry method used in the app (see lib/logger.ts).
 */

export function initSentry() {}

export const Sentry = {
  wrap: <T>(component: T): T => component,
  setUser: () => {},
  captureException: () => {},
  captureMessage: () => {},
  addBreadcrumb: () => {},
};
