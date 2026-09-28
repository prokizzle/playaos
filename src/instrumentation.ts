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

/**
 * Next.js raises this from its own App Router action handler (`next/dist/server/app-render/action-handler.js`,
 * error code E975) for a multipart POST that is not a fetch action and carries no `$ACTION_ID_*` /
 * `$ACTION_REF_*` field the running build knows. `areAllActionIdsValid()` returns `hasAtLeastOneAction`, so a
 * form post with no action fields at all is rejected too — and `hasServerActions()` is build-wide, which means
 * that once any route in this app defines a server action, *every* page route answers a plain multipart POST
 * with this 500. Verified against a production build: POST multipart to `/` (no such form exists here) throws,
 * while a POST carrying a bogus `Next-Action` header takes the graceful path (404 `Server action not found.`).
 *
 * Nothing in this repo can prevent it, and nothing behind it is user-visible: bots posting junk forms to a page
 * URL, link prefetchers and stale tabs after a deploy all land here. Next.js documents this class as deployment
 * skew ("Deployment considerations", app/guides/server-actions) and the handler carries a TODO to "handle this
 * case more gracefully". Every form in this app either submits through the fetch-action path or targets a GET /
 * API route, so reporting it only produces noise (Sentry PLAYA-OS-19, and the same signature in the sibling
 * projects).
 *
 * Deliberately narrow: only Next's own unrecognized-action error, not the rest of the action-handler error
 * family (e.g. `Invalid Server Actions request.` / E80), which stays reportable.
 */
const NEXT_UNRECOGNIZED_ACTION_CODE = "E975";
const NEXT_UNRECOGNIZED_ACTION_MESSAGE = "Failed to find Server Action";

function isUnrecognizedServerActionPost(error: Error): boolean {
  if (error.message.startsWith(NEXT_UNRECOGNIZED_ACTION_MESSAGE)) return true;
  return (error as { __NEXT_ERROR_CODE?: unknown }).__NEXT_ERROR_CODE === NEXT_UNRECOGNIZED_ACTION_CODE;
}

export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  const error = args[0];
  if (error instanceof Error) {
    if (error.name === "ActionError" && EXPECTED_AUTH_MESSAGES.includes(error.message)) {
      return;
    }
    if (isUnrecognizedServerActionPost(error)) {
      return;
    }
  }
  Sentry.captureRequestError(...args);
};
