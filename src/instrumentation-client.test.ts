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

    // biome-ignore lint/style/noNonNullAssertion: verified by expect above
    const beforeSend = config.beforeSend!;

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
