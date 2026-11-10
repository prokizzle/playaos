import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

import { filterClientSentryEvent } from "./sentry-client-filter";

describe("Vercel toolbar errors", () => {
  function toolbarEvent(): ErrorEvent {
    return {
      type: undefined,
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
    const event: ErrorEvent = {
      type: undefined,
      message: "TypeError: Cannot read properties of null (reading 'getItem')",
    };
    expect(filterClientSentryEvent(event)).toBe(event);
  });
});

// Source mapping identifies the SDK wrapper only after ingestion; the browser sees an app frame.
describe("Givebutter raw-stack provenance", () => {
  function widgetEvent(): ErrorEvent {
    return {
      type: undefined,
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Failed to fetch (widgets.givebutter.com)",
            stacktrace: {
              frames: [
                { filename: "app:///latest.umd.cjs" },
                { filename: "app:///_next/static/chunks/app-runtime.js" },
              ],
            },
          },
        ],
      },
    };
  }
  it("retains a raw widget failure with an ambiguous app-runtime frame", () => {
    const event = widgetEvent();
    expect(filterClientSentryEvent(event)).toBe(event);
  });
  it("retains a mixed application/widget stack", () => {
    const event = widgetEvent();
    event.exception?.values?.[0]?.stacktrace?.frames?.push({ filename: "src/components/checkout.tsx" });
    expect(filterClientSentryEvent(event)).toBe(event);
  });
  it("retains an unknown bundle failure without widget attribution", () => {
    const event = widgetEvent();
    const value = event.exception?.values?.[0];
    if (value) value.value = "Failed to fetch";
    expect(filterClientSentryEvent(event)).toBe(event);
  });
  it("retains a non-network widget error", () => {
    const event = widgetEvent();
    const value = event.exception?.values?.[0];
    if (value) value.value = "Widget payment configuration rejected";
    expect(filterClientSentryEvent(event)).toBe(event);
  });
});
