import { axiomOnRequestError } from "@playa-os/portal-infra/axiom/instrumentation";
import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }
}

/**
 * Next.js raises this from its own App Router action handler (`next/dist/server/app-render/action-handler.js`,
 * error code E975) for a multipart POST that is not a fetch action and carries no `$ACTION_ID_*` /
 * `$ACTION_REF_*` field the running build knows. A stale RSC cache across a deploy, a link prefetcher or a
 * bot probing a page URL all land here. Nothing in the portal can prevent it and nothing behind it is
 * user-visible, so reporting it only produces noise (PLA-1284; the same signature already filtered in the
 * sibling projects).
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
  if (error instanceof Error && isUnrecognizedServerActionPost(error)) {
    return;
  }
  // Axiom first, fire-and-forget: it never throws or rejects, and is inert without AXIOM_TOKEN (ADR-137).
  // The try/catch keeps Sentry reporting intact even if that contract ever breaks.
  try {
    void axiomOnRequestError(...args);
  } catch {
    // Intentionally empty: Sentry below is the report of record.
  }
  Sentry.captureRequestError(...args);
};
