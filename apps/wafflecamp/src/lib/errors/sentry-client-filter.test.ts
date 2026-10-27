import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

import { filterClientSentryEvent } from "./sentry-client-filter";

describe("Vercel toolbar errors", () => {
  function toolbarEvent(): ErrorEvent {
    return {
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read properties of null (reading 'getItem')",
            stacktrace: { frames: [{ filename: "app:///_next-live/feedback/instrument.522affce.js" }] },
          },
        ],
      },
    };
  }

  it("drops the injected toolbar failure from WAFFLES-ADMIN-A0", () => {
    expect(filterClientSentryEvent(toolbarEvent())).toBeNull();
  });

  it("keeps the same error from an application bundle", () => {
    const event = toolbarEvent();
    const value = event.exception?.values?.[0];
    if (!value) throw new Error("missing fixture exception");
    value.stacktrace = { frames: [{ filename: "https://wafflecamp.com/_next/static/chunks/pay-dues.js" }] };
    expect(filterClientSentryEvent(event)).toBe(event);
  });

  it("keeps mixed toolbar and application stacks", () => {
    const event = toolbarEvent();
    event.exception?.values?.[0]?.stacktrace?.frames?.push({ filename: "src/components/payment.tsx" });
    expect(filterClientSentryEvent(event)).toBe(event);
  });

  it("keeps errors with no stack identifying the toolbar", () => {
    const event: ErrorEvent = { message: "TypeError: Cannot read properties of null (reading 'getItem')" };
    expect(filterClientSentryEvent(event)).toBe(event);
  });
});
