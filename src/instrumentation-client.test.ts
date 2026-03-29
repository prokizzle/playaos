import { describe, expect, it, vi } from "vitest";

// Mock Sentry before importing the instrumentation module so we can
// inspect the init configuration without actually talking to Sentry.
const initMock = vi.fn();

vi.mock("@sentry/nextjs", () => {
  return {
    init: initMock,
    replayIntegration: vi.fn(() => ({})),
    browserTracingIntegration: vi.fn(() => ({})),
    captureRouterTransitionStart: vi.fn(),
  };
});

interface SentryEvent {
  message?: string;
  exception?: {
    values?: Array<{ value?: string; stacktrace?: { frames?: Array<{ filename?: string }> } }>;
  };
}

type BeforeSendFn = (event: SentryEvent, hint?: unknown) => SentryEvent | null;

/**
 * Extract the beforeSend function from the Sentry init config.
 * The module is cached after the first import, so all tests share the same config.
 */
async function getBeforeSend(): Promise<BeforeSendFn> {
  await import("./instrumentation-client");
  const config = initMock.mock.calls[0][0] as { beforeSend?: BeforeSendFn };
  const beforeSend = config.beforeSend;
  if (!beforeSend) {
    throw new Error("beforeSend not configured in Sentry init");
  }
  return beforeSend;
}

describe("src/instrumentation-client Sentry config", () => {
  it("configures Sentry to ignore React hydration errors", async () => {
    // Import after mocking so the top-level Sentry.init call uses our mock.
    await import("./instrumentation-client");

    expect(initMock).toHaveBeenCalledTimes(1);
    const config = initMock.mock.calls[0][0] as { ignoreErrors?: unknown };

    expect(Array.isArray(config.ignoreErrors)).toBe(true);
    expect(config.ignoreErrors).toContain("Hydration Error");
  });

  it("filters noisy OneSignal service worker errors before sending to Sentry", async () => {
    // Import after mocking so the top-level Sentry.init call uses our mock.
    await import("./instrumentation-client");

    expect(initMock).toHaveBeenCalledTimes(1);
    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };

    expect(typeof config.beforeSend).toBe("function");

    const beforeSend = config.beforeSend;
    if (!beforeSend) {
      throw new Error("beforeSend not configured in Sentry init");
    }

    // OneSignal service worker script load error should be dropped
    const onesignalEvent = {
      message:
        "SecurityError: Script https://app.example.com/OneSignalSDK.sw.js?appId=0f239bf5-59a9-4f2e-a173-9bc73c22a1b8&sdkVersion=160510 load failed",
    };

    const dropped = beforeSend(onesignalEvent, undefined);
    expect(dropped).toBeNull();

    // Other SecurityError without the OneSignal SDK should still be sent
    const otherEvent = {
      message:
        "SecurityError: Failed to register a ServiceWorker for scope ('https://app.example.com/') with script ('https://app.example.com/sw.js'): The script resource is behind a redirect",
    };

    const passedThrough = beforeSend(otherEvent, undefined);
    expect(passedThrough).toBe(otherEvent);
  });
});

describe("src/instrumentation-client beforeSend filters", () => {
  it("drops events with chrome-extension:// stack frames", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = {
      exception: {
        values: [
          { value: "Some extension error", stacktrace: { frames: [{ filename: "chrome-extension://abc/bg.js" }] } },
        ],
      },
    };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with moz-extension:// stack frames", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = {
      exception: {
        values: [
          { value: "Some extension error", stacktrace: { frames: [{ filename: "moz-extension://xyz/content.js" }] } },
        ],
      },
    };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with 'ResizeObserver loop' in the message", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "ResizeObserver loop limit exceeded" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with 'TokenExpiredError' in the message", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "TokenExpiredError: jwt expired" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops OneSignal page SDK errors", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "Failed to load OneSignalSDK.page.js" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with 'jwt expired' in the message", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "jwt expired" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with 'Session expired' in the message", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "Session expired" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with 'NEXT_NOT_FOUND' in the message", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = { message: "NEXT_NOT_FOUND" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("drops events with safari-extension:// stack frames", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = {
      exception: {
        values: [
          {
            value: "Some safari extension error",
            stacktrace: { frames: [{ filename: "safari-extension://xyz/content.js" }] },
          },
        ],
      },
    };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("passes through normal app errors unchanged", async () => {
    const beforeSend = await getBeforeSend();
    const event: SentryEvent = {
      exception: {
        values: [
          {
            value: "TypeError: Cannot read properties of undefined",
            stacktrace: { frames: [{ filename: "https://app.example.com/_next/static/chunks/main.js" }] },
          },
        ],
      },
    };
    expect(beforeSend(event, undefined)).toBe(event);
  });
});
