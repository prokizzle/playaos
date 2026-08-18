import { describe, expect, it } from "vitest";

import { filterClientSentryEvent } from "./sentry-client-before-send";

describe("portal filterClientSentryEvent", () => {
  it("drops Instagram/Facebook in-app-browser webkit.messageHandlers noise", () => {
    const event = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
          },
        ],
      },
    };
    expect(filterClientSentryEvent(event)).toBeNull();
  });

  it("drops chrome-extension stack frames", () => {
    const event = {
      exception: {
        values: [
          { value: "Some extension error", stacktrace: { frames: [{ filename: "chrome-extension://abc/bg.js" }] } },
        ],
      },
    };
    expect(filterClientSentryEvent(event)).toBeNull();
  });

  it("drops chrome-extension frames on a later chained exception", () => {
    const event = {
      exception: {
        values: [
          { value: "Something went wrong" },
          { value: "wrapped", stacktrace: { frames: [{ filename: "chrome-extension://abc/bg.js" }] } },
        ],
      },
    };
    expect(filterClientSentryEvent(event)).toBeNull();
  });

  it("keeps unrelated TypeErrors", () => {
    const event = {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read properties of undefined (reading 'id')",
            stacktrace: { frames: [{ filename: "https://demo.playaos.app/_next/static/chunks/app/layout.js" }] },
          },
        ],
      },
    };
    expect(filterClientSentryEvent(event)).toBe(event);
  });
});
