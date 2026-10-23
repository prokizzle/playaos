// @vitest-environment node
import * as Sentry from "@sentry/nextjs";
import { describe, expect, it, vi } from "vitest";

import { isStaleServerActionEvent } from "./src/lib/errors/stale-server-action";

/**
 * Proves the guard on the path production actually uses, not just as a pure predicate:
 * the real @sentry/nextjs client is initialised with the same `beforeSend` filter that
 * sentry.server.config.ts installs, then errors are pushed through
 * `captureRequestError` — the hook Next.js calls via `onRequestError` in
 * src/instrumentation.ts, and the one that captured WAFFLES-ADMIN-99.
 *
 * Events that survive `beforeSend` are observed through the client's `afterSendEvent`
 * hook, so the assertion tracks what the SDK would actually deliver instead of racing
 * on flush timing. A regression that stops beforeSend from applying to request-error
 * events fails here instead of silently re-flooding the project-wide error count
 * (WAFFLES-ADMIN-30).
 */
const delivered: Record<string, unknown>[] = [];

Sentry.init({
  dsn: "https://examplePublicKey@o0.ingest.us.sentry.io/0",
  environment: "test",
  beforeSend: (event, hint) => (isStaleServerActionEvent(event, hint) ? null : event),
  transport: () => ({
    send: async () => ({}),
    flush: async () => true,
  }),
});

Sentry.getClient()?.on("afterSendEvent", (event) => {
  delivered.push(event as unknown as Record<string, unknown>);
});

/** Exception message of a delivered event, e.g. "Error: Failed to load application counts". */
function exceptionMessage(event: Record<string, unknown>): string {
  const values = (event.exception as { values?: { type?: string; value?: string }[] } | undefined)?.values ?? [];
  const last = values[values.length - 1];

  return `${last?.type ?? ""}: ${last?.value ?? ""}`;
}

/** Exactly what Next.js passed to onRequestError for the 2026-09-24 production events. */
const STALE_ACTION_ERROR = new Error(
  "Failed to find Server Action. This request might be from an older or newer deployment.\n" +
    "Read more: https://nextjs.org/docs/messages/failed-to-find-server-action",
);

const REQUEST = { path: "/", method: "POST", headers: {} };
const ERROR_CONTEXT = { routerKind: "App Router", routePath: "/(external)/page", routeType: "render" };

describe("sentry.server.config filter on the captureRequestError path", () => {
  it("drops the deployment-skew Server Action error and delivers a genuine error", async () => {
    Sentry.captureRequestError(STALE_ACTION_ERROR, REQUEST, ERROR_CONTEXT);
    Sentry.captureRequestError(new Error("Failed to load application counts"), REQUEST, ERROR_CONTEXT);
    await Sentry.flush(5000);
    await vi.waitFor(() => expect(delivered).toHaveLength(1), { timeout: 5000 });

    // Same client, same batch: only the genuine error survives the filter.
    expect(delivered.map(exceptionMessage)).toEqual(["Error: Failed to load application counts"]);
  });
});
