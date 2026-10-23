import { describe, expect, it, vi } from "vitest";

// Mock Sentry before importing the config so we can inspect the init options
// without talking to Sentry.
const initMock = vi.fn();

vi.mock("@sentry/nextjs", () => {
  return {
    init: initMock,
    nativeNodeFetchIntegration: vi.fn(() => ({})),
  };
});

vi.mock("@supabase/sentry-js-integration", () => {
  return { supabaseIntegration: vi.fn(() => ({})) };
});

type BeforeSend = (event: Record<string, unknown>, hint?: unknown) => unknown;

async function getBeforeSend(): Promise<BeforeSend> {
  // Import after mocking so the top-level Sentry.init call uses our mock.
  await import("./sentry.server.config");

  const config = initMock.mock.calls[0]?.[0] as { beforeSend?: unknown } | undefined;
  expect(typeof config?.beforeSend).toBe("function");
  if (typeof config?.beforeSend !== "function") throw new Error("expected beforeSend");

  return config.beforeSend as BeforeSend;
}

describe("sentry.server.config beforeSend", () => {
  it("initialises Sentry with a beforeSend filter", async () => {
    await getBeforeSend();

    expect(initMock).toHaveBeenCalledTimes(1);
  });

  it("drops the deployment-skew Server Action error captured by onRequestError", async () => {
    const beforeSend = await getBeforeSend();

    // Shape of the production event on WAFFLES-ADMIN-99 (mechanism
    // auto.function.nextjs.on_request_error, transaction POST /(external)/page,
    // release 604372d8, 8 events in the hour before the WAFFLES-ADMIN-30 alert).
    const staleActionEvent = {
      event_id: "3fe90ccc53d84c28b563b8e48960fbaa",
      message: "",
      exception: {
        values: [
          {
            type: "Error",
            value:
              "Failed to find Server Action. This request might be from an older or newer deployment.\n" +
              "Read more: https://nextjs.org/docs/messages/failed-to-find-server-action",
            mechanism: { type: "auto.function.nextjs.on_request_error", handled: false },
          },
        ],
      },
    };

    expect(beforeSend(staleActionEvent, undefined)).toBeNull();
  });

  it("drops a stale Server Action error delivered via the original exception", async () => {
    const beforeSend = await getBeforeSend();

    const event = { message: "", exception: { values: [{ type: "Error", value: "unknown" }] } };
    const hint = {
      originalException: new Error(
        "Failed to find Server Action. This request might be from an older or newer deployment.",
      ),
    };

    expect(beforeSend(event, hint)).toBeNull();
  });

  it("keeps genuine server errors so they still reach Sentry", async () => {
    const beforeSend = await getBeforeSend();

    const realError = {
      message: "",
      exception: {
        values: [
          {
            type: "Error",
            value: 'Error: {"code":"PGRST002","message":"Could not query the database for the schema cache"}',
          },
        ],
      },
    };

    expect(beforeSend(realError, undefined)).toBe(realError);

    const fetchFailed = { message: "TypeError: fetch failed", exception: { values: [] } };
    expect(beforeSend(fetchFailed, undefined)).toBe(fetchFailed);
  });
});
