import { describe, expect, it, vi } from "vitest";

// Mock Sentry before importing the instrumentation module so we can
// inspect the init configuration without actually talking to Sentry.
const initMock = vi.fn();

vi.mock("@sentry/nextjs", () => {
  return {
    init: initMock,
    replayIntegration: vi.fn(() => ({})),
    feedbackIntegration: vi.fn(() => ({ name: "Feedback" })),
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

  it("disables session and error-triggered Replay without initializing its integration", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0];
    expect(config.replaysSessionSampleRate).toBe(0);
    expect(config.replaysOnErrorSampleRate).toBe(0);
    const { replayIntegration } = await import("@sentry/nextjs");
    expect(replayIntegration).not.toHaveBeenCalled();
    expect(config.dsn).toBeTruthy();
    expect(config.tracesSampleRate).toBe(1);
  });

  it("filters Next.js server-action unexpected response in beforeSend", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    expect(typeof config.beforeSend).toBe("function");
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Stack-less server-action session expiry error should be dropped
    const serverActionError = {
      exception: {
        values: [{ value: "An unexpected response was received from the server." }],
      },
    };
    expect(beforeSend(serverActionError, undefined)).toBeNull();

    // With first-party app stack should still be dropped (SessionMonitor handles it)
    const serverActionWithAppStack = {
      exception: {
        values: [
          {
            value: "An unexpected response was received from the server.",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(serverActionWithAppStack, undefined)).toBeNull();

    // Unknown origin (no app code, no extension) should pass through for visibility
    const serverActionUnknownOrigin = {
      exception: {
        values: [
          {
            value: "An unexpected response was received from the server.",
            stacktrace: {
              frames: [{ filename: "https://cdn.example.com/some-library.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(serverActionUnknownOrigin, undefined)).toBe(serverActionUnknownOrigin);
  });

  it("drops in-app-browser window.webkit.messageHandlers bridge noise", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Instagram/Facebook in-app browsers inject a native bridge that throws when
    // window.webkit.messageHandlers is absent — third-party, not our code.
    const webkitBridgeNoise = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
            stacktrace: { frames: [{ function: "sendDataToNative" }, { function: "sendPageHideMessage" }] },
          },
        ],
      },
    };
    expect(beforeSend(webkitBridgeNoise, undefined)).toBeNull();
  });

  it("filters extension DOM and generic network noise only when stack lacks app code", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    const parentNodeNoise = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read properties of null (reading 'parentNode')",
          },
        ],
      },
    };
    expect(beforeSend(parentNodeNoise, undefined)).toBeNull();

    const parentNodeWithAppStack = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read properties of null (reading 'parentNode')",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(parentNodeWithAppStack, undefined)).toBe(parentNodeWithAppStack);

    const loadFailedNoise = {
      exception: {
        values: [{ type: "TypeError", value: "Load failed" }],
      },
    };
    expect(beforeSend(loadFailedNoise, undefined)).toBeNull();

    const loadFailedWithAppStack = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Load failed",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(loadFailedWithAppStack, undefined)).toBe(loadFailedWithAppStack);

    const networkErrorNoise = {
      exception: {
        values: [{ type: "TypeError", value: "network error" }],
      },
    };
    expect(beforeSend(networkErrorNoise, undefined)).toBeNull();

    const networkErrorWithAppStack = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "network error",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(networkErrorWithAppStack, undefined)).toBe(networkErrorWithAppStack);
  });

  it("drops IndexedDB user-cleared / aborted transaction noise", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    const deletedDb = {
      exception: {
        values: [{ value: "Database deleted by request of the user" }],
      },
    };
    expect(beforeSend(deletedDb, undefined)).toBeNull();

    const deletedDbWithAppStack = {
      exception: {
        values: [
          {
            value: "Database deleted by request of the user",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(deletedDbWithAppStack, undefined)).toBe(deletedDbWithAppStack);

    const deletedDbUnknownOrigin = {
      exception: {
        values: [
          {
            value: "Database deleted by request of the user",
            stacktrace: {
              frames: [{ filename: "https://cdn.example.com/vendor/idb.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(deletedDbUnknownOrigin, undefined)).toBe(deletedDbUnknownOrigin);

    const deletedDbExtension = {
      exception: {
        values: [
          {
            value: "Database deleted by request of the user",
            stacktrace: {
              frames: [{ filename: "chrome-extension://abcd/background.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(deletedDbExtension, undefined)).toBeNull();

    const abortedTx = {
      exception: {
        values: [{ value: "AbortError: The transaction was aborted" }],
      },
    };
    expect(beforeSend(abortedTx, undefined)).toBeNull();

    const abortedTxWithAppStack = {
      exception: {
        values: [
          {
            value: "AbortError: The transaction was aborted",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(abortedTxWithAppStack, undefined)).toBe(abortedTxWithAppStack);

    const otherAbort = {
      exception: {
        values: [{ value: "AbortError: unrelated" }],
      },
    };
    expect(beforeSend(otherAbort, undefined)).toBe(otherAbort);
  });

  it("filters noisy OneSignal service worker errors before sending to Sentry", async () => {
    // Import after mocking so the top-level Sentry.init call uses our mock.
    await import("./instrumentation-client");

    expect(initMock).toHaveBeenCalledTimes(1);
    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };

    expect(typeof config.beforeSend).toBe("function");
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // OneSignal service worker script load error should be dropped
    const onesignalEvent = {
      message:
        "SecurityError: Script https://wafflecamp.com/OneSignalSDK.sw.js?appId=0f239bf5-59a9-4f2e-a173-9bc73c22a1b8&sdkVersion=160510 load failed",
    };

    const dropped = beforeSend(onesignalEvent, undefined);
    expect(dropped).toBeNull();

    // Other SecurityError without the OneSignal SDK should still be sent
    const otherEvent = {
      message:
        "SecurityError: Failed to register a ServiceWorker for scope ('https://wafflecamp.com/') with script ('https://wafflecamp.com/sw.js'): The script resource is behind a redirect",
    };

    const passedThrough = beforeSend(otherEvent, undefined);
    expect(passedThrough).toBe(otherEvent);
  });

  it("filters Firefox reader mode extension errors before sending to Sentry", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    expect(typeof config.beforeSend).toBe("function");
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Firefox __firefox__ reference error should be dropped
    const firefoxRefError = {
      exception: {
        values: [{ value: "ReferenceError: Can't find variable: __firefox__" }],
      },
    };
    expect(beforeSend(firefoxRefError, undefined)).toBeNull();

    // Firefox reader mode TypeError should be dropped
    const firefoxTypeError = {
      exception: {
        values: [{ value: "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')" }],
      },
    };
    expect(beforeSend(firefoxTypeError, undefined)).toBeNull();

    // Normal ReferenceError should still pass through
    const normalError = {
      exception: {
        values: [{ value: "ReferenceError: myVar is not defined" }],
      },
    };
    expect(beforeSend(normalError, undefined)).toBe(normalError);
  });

  it("filters Givebutter, browser extension, and Supabase domain errors", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    expect(typeof config.beforeSend).toBe("function");
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // "invalid origin" from Givebutter widget should be dropped
    const givebutterError = {
      exception: { values: [{ value: "invalid origin" }] },
    };
    expect(beforeSend(givebutterError, undefined)).toBeNull();

    // Browser extension runtime.sendMessage "Tab not found" should be dropped
    const extensionError = {
      message: "Error: Invalid call to runtime.sendMessage(). Tab not found.",
    };
    expect(beforeSend(extensionError, undefined)).toBeNull();

    // Supabase domain restriction should be dropped
    const domainError = {
      exception: { values: [{ value: "Can only be used on: https://wafflecamp.com" }] },
    };
    expect(beforeSend(domainError, undefined)).toBeNull();

    // Chrome autofill/credential manager IndexedDB rejection should be dropped
    const chromeAutofillError = {
      exception: {
        values: [{ value: "Object Not Found Matching Id:1, MethodName:update, ParamCount:4" }],
      },
    };
    expect(beforeSend(chromeAutofillError, undefined)).toBeNull();

    // Unrelated promise rejection should still pass through
    const unrelatedRejection = {
      exception: { values: [{ value: "Object does not exist in store" }] },
    };
    expect(beforeSend(unrelatedRejection, undefined)).toBe(unrelatedRejection);
  });

  it("filters transient TypeError: Failed to fetch before sending to Sentry (WAFW-277)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    expect(typeof config.beforeSend).toBe("function");
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    const failedToFetch = {
      exception: { values: [{ type: "TypeError", value: "Failed to fetch" }] },
    };
    expect(beforeSend(failedToFetch, undefined)).toBeNull();

    // Frames present but no usable paths/functions — treat as stack-less noise
    const failedToFetchEmptyFrames = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Failed to fetch",
            stacktrace: {
              frames: [{ filename: "", abs_path: "", function: undefined }],
            },
          },
        ],
      },
    };
    expect(beforeSend(failedToFetchEmptyFrames, undefined)).toBeNull();

    // Failed to fetch with a first-party stack should still be reported
    const failedToFetchWithAppStack = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Failed to fetch",
            stacktrace: {
              frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/app/layout.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(failedToFetchWithAppStack, undefined)).toBe(failedToFetchWithAppStack);

    // Extension stack can contain `/src/` — must not be treated as first-party app code
    const failedToFetchExtensionWithSrcPath = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Failed to fetch",
            stacktrace: {
              frames: [{ filename: "chrome-extension://abcd1234/src/background.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(failedToFetchExtensionWithSrcPath, undefined)).toBeNull();

    // Unknown origin (no app code, no extension) — should pass through for visibility (line 232 branch)
    const failedToFetchUnknownOrigin = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Failed to fetch",
            stacktrace: {
              frames: [{ filename: "https://cdn.example.com/vendor/lib.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(failedToFetchUnknownOrigin, undefined)).toBe(failedToFetchUnknownOrigin);

    // Other TypeErrors should still pass through
    const otherTypeError = {
      exception: { values: [{ value: "TypeError: Cannot read properties of undefined" }] },
    };
    expect(beforeSend(otherTypeError, undefined)).toBe(otherTypeError);
  });

  it("drops Load failed with non-extension non-app-code stack (line 184 branch)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // "Load failed" with a CDN/vendor stack (no app code, no extension) — dropped
    const loadFailedUnknownOrigin = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Load failed",
            stacktrace: {
              frames: [{ filename: "https://cdn.example.com/some-vendor.js" }],
            },
          },
        ],
      },
    };
    expect(beforeSend(loadFailedUnknownOrigin, undefined)).toBeNull();
  });

  it("includes string originalException in text check (line 87 true branch)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // originalException is a plain string — should be pushed into parts and contribute to combined
    // The event itself is benign so it passes through (returns the event, not null)
    const event = { exception: { values: [{ value: "some unexpected error" }] } };
    const hint = { originalException: "some unexpected error" };
    expect(beforeSend(event, hint)).toBe(event);
  });

  it("includes originalException.message when hint has an error-like object (line 90 branch)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // originalException is an object with a message property (not a string, not an Error instance)
    const event = { exception: { values: [{ value: "some benign error" }] } };
    const hint = { originalException: { message: "some benign error detail" } };
    expect(beforeSend(event, hint)).toBe(event);
  });

  it("pushes Error originalException stack into collectErrorStackText (line 30 branch)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // "Load failed" TypeError with no event frames; hint.originalException is a real Error
    // whose .stack is extension-only — collectErrorStackText picks up original.stack (line 30)
    // and the network-error filter drops this event.
    const event = {
      exception: {
        values: [{ type: "TypeError", value: "Load failed" }],
      },
    };
    const err = new Error("Load failed");
    err.stack = "TypeError: Load failed\n    at chrome-extension://abc/content.js:1:1";
    const hint = { originalException: err };
    expect(beforeSend(event, hint)).toBeNull();
  });

  it("skips null elements in exception values array (L76 arm0: !value → continue)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // exception.values contains a null entry — triggers the !value guard (arm0)
    const event = {
      exception: {
        values: [null, { type: "Error", value: "real error" }],
      },
    };
    // Event doesn't match any filter — passes through unchanged
    expect(beforeSend(event, undefined)).toBe(event);
  });

  it("skips push when value.value is not a string (L80 arm1: typeof value.value !== string)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // value has type but no value string — L80 arm1 fires (value.value not a string)
    const event = { exception: { values: [{ type: "CustomError" }] } };
    expect(beforeSend(event, undefined)).toBe(event);
  });

  it("collectErrorStackText skips loop when exception values is not an array (L17 arm1)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Event has message matching "Load failed" + "TypeError" filter but no exception.values
    // → collectErrorStackText called → Array.isArray(undefined) = false → L17 arm1
    // → stackText = "" → dropped (empty stack = no app code)
    const event = { message: "TypeError: Load failed" };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("evaluates OneSignalSDKWorker arm without ServiceWorker present (L96 arm3 covered false)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Contains "OneSignalSDKWorker" but NOT "ServiceWorker" → arm3 evaluated as false → passes through
    const event = { exception: { values: [{ value: "OneSignalSDKWorker fetch failed" }] } };
    expect(beforeSend(event, undefined)).toBe(event);
  });

  it("evaluates selectNode without 'no parent' present (L166 arm3 covered false)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    // Contains "selectNode" but NOT "no parent" → arm3 of L166 binary-expr evaluated as false
    const event = { exception: { values: [{ value: "selectNode operation failed" }] } };
    expect(beforeSend(event, undefined)).toBe(event);
  });

  it("drops DOM ErrorEvent-like objects from dynamic import() failures (WAFFLES-ADMIN-7C/44)", async () => {
    await import("./instrumentation-client");

    const config = initMock.mock.calls[0][0] as {
      beforeSend?: (event: unknown, hint?: unknown) => unknown;
    };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    const domEvent = { isTrusted: true, type: "error" };

    // Sentry's own unhandledrejection path — originalException is the DOM event
    const sentryCapture = { exception: { values: [{ value: "<unknown>" }] } };
    expect(beforeSend(sentryCapture, { originalException: domEvent })).toBeNull();

    // Our GlobalErrorHandlers path — logError wraps it in event.extra.originalError
    const globalHandlerCapture = { extra: { originalError: domEvent } };
    expect(beforeSend(globalHandlerCapture, undefined)).toBeNull();

    // Real Error instances must still pass through
    const realError = new Error("actual app error");
    const realEvent = { exception: { values: [{ value: "actual app error" }] } };
    expect(beforeSend(realEvent, { originalException: realError })).toBe(realEvent);
  });

  it("drops remoteconfig/storage-open IDBDatabase errors (WAFFLES-ADMIN-7B)", async () => {
    await import("./instrumentation-client");
    const config = initMock.mock.calls[0][0] as { beforeSend?: (event: unknown, hint?: unknown) => unknown };
    if (typeof config.beforeSend !== "function") throw new Error("expected beforeSend");
    const beforeSend = config.beforeSend;

    const event = { exception: { values: [{ value: "remoteconfig/storage-open failed" }] } };
    expect(beforeSend(event, undefined)).toBeNull();
  });

  it("passes shouldCreateSpanForRequest for non-Supabase URLs", async () => {
    await import("./instrumentation-client");

    const _config = initMock.mock.calls[0][0] as { integrations?: unknown[] };
    // browserTracingIntegration is called with shouldCreateSpanForRequest
    const { browserTracingIntegration } = await import("@sentry/nextjs");
    expect(browserTracingIntegration).toHaveBeenCalled();
    const [[opts]] = (browserTracingIntegration as ReturnType<typeof vi.fn>).mock.calls;
    const fn = (opts as { shouldCreateSpanForRequest?: (url: string) => boolean }).shouldCreateSpanForRequest;
    expect(typeof fn).toBe("function");
    if (typeof fn !== "function") return;

    // Non-Supabase URL — should create span
    expect(fn("https://api.example.com/data")).toBe(true);
  });
});
