import { afterAll, describe, expect, it, vi } from "vitest";

// sentry.ts initialises on import when SENTRY_DSN is set, so it is set before the import below.
const { init } = vi.hoisted(() => {
  process.env.SENTRY_DSN = "https://public@o0.ingest.sentry.io/0";
  return { init: vi.fn() };
});

vi.mock("@sentry/node", () => ({ init, captureException: vi.fn(), addBreadcrumb: vi.fn(), flush: vi.fn() }));

import { scrubSensitiveHeaders } from "./sentry";

afterAll(() => {
  delete process.env.SENTRY_DSN;
});

describe("Sentry request header scrubbing", () => {
  it("runs on every error and transaction event", () => {
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({ beforeSend: scrubSensitiveHeaders, beforeSendTransaction: scrubSensitiveHeaders }),
    );
  });

  it("drops credential headers in any letter case and keeps the rest", () => {
    const event = {
      request: {
        url: "https://api.playaos.app/api/internal/jobs/email-retry",
        headers: {
          Authorization: "Bearer scheduled-jobs-key",
          cookie: "sb-access-token=1",
          "X-Camp-Key": "camp-key",
          "X-Signing-Token": "signing-token",
          "x-supabase-webhook-secret": "webhook-secret",
          "content-type": "application/json",
          "x-request-id": "req-1",
        },
      },
    };

    expect(scrubSensitiveHeaders(event)).toEqual({
      request: {
        url: "https://api.playaos.app/api/internal/jobs/email-retry",
        headers: { "content-type": "application/json", "x-request-id": "req-1" },
      },
    });
  });

  it("scrubs credential headers when Sentry passes them as [name, value] tuples", () => {
    const event = {
      request: {
        url: "https://api.playaos.app/api/internal/jobs/ping",
        // Sentry Event typings model headers as a string map; runtime also accepts tuples.
        headers: [
          ["Authorization", "Bearer scheduled-jobs-key"],
          ["content-type", "application/json"],
          ["X-Camp-Key", "camp-key"],
        ] as unknown as Record<string, string>,
      },
    };

    expect(scrubSensitiveHeaders(event)).toEqual({
      request: {
        url: "https://api.playaos.app/api/internal/jobs/ping",
        headers: { "content-type": "application/json" },
      },
    });
  });

  it("leaves an event without request headers as it is", () => {
    expect(scrubSensitiveHeaders({ message: "no request" })).toEqual({ message: "no request" });
  });
});
