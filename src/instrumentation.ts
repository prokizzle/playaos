import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

// Expected auth errors that the portal layout handles gracefully (shows <NotAMember /> or redirects).
// Filter these from Sentry to avoid noisy error reports for normal control flow.
const EXPECTED_AUTH_MESSAGES = [
  "Not authenticated",
  "No organization context",
  "Organization not found",
  "Profile not found",
];

export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  const error = args[0];
  if (error instanceof Error && error.name === "ActionError" && EXPECTED_AUTH_MESSAGES.includes(error.message)) {
    return;
  }
  Sentry.captureRequestError(...args);
};
