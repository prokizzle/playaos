// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  DEFERRAL_COUNT_KEY,
  DeferredError,
  MAX_DEFERRALS,
  deferralsExhausted,
  nextDeferralPayload,
  readDeferralCount,
} from "./deferral";

describe("DeferredError", () => {
  it("is distinguishable from an ordinary Error", () => {
    const deferred: unknown = new DeferredError("waiting on camp+art");
    const plain: unknown = new Error("upstream 500");

    expect(deferred instanceof DeferredError).toBe(true);
    expect(plain instanceof DeferredError).toBe(false);
    // Still an Error, so existing `err instanceof Error` message handling works.
    expect(deferred instanceof Error).toBe(true);
    expect((deferred as Error).name).toBe("DeferredError");
  });
});

describe("readDeferralCount", () => {
  it("returns 0 for a message that has never been deferred", () => {
    expect(readDeferralCount({ resource: "event", year: 2026 })).toBe(0);
  });

  it("reads the counter the previous deferral wrote", () => {
    expect(readDeferralCount({ [DEFERRAL_COUNT_KEY]: 7 })).toBe(7);
  });

  it("ignores values that aren't positive integers", () => {
    // A malformed counter must not be trusted to *reduce* the budget either —
    // falling back to 0 keeps the message retrying rather than dead-lettering.
    for (const bad of ["3", 2.5, -1, Number.NaN, null, undefined, {}]) {
      expect(readDeferralCount({ [DEFERRAL_COUNT_KEY]: bad })).toBe(0);
    }
  });
});

describe("nextDeferralPayload", () => {
  it("advances the counter and preserves the original job fields", () => {
    const next = nextDeferralPayload({ resource: "event", year: 2026 });
    expect(next).toEqual({ resource: "event", year: 2026, [DEFERRAL_COUNT_KEY]: 1 });
  });

  it("increments an existing counter", () => {
    const next = nextDeferralPayload({ resource: "event", year: 2026, [DEFERRAL_COUNT_KEY]: 4 });
    expect(next[DEFERRAL_COUNT_KEY]).toBe(5);
  });

  it("does not mutate the message it was given", () => {
    const original = { resource: "event", year: 2026 };
    nextDeferralPayload(original);
    expect(original).toEqual({ resource: "event", year: 2026 });
  });
});

describe("deferralsExhausted", () => {
  it("is false below the budget", () => {
    expect(deferralsExhausted({ [DEFERRAL_COUNT_KEY]: MAX_DEFERRALS - 1 })).toBe(false);
  });

  it("is true at and above the budget", () => {
    expect(deferralsExhausted({ [DEFERRAL_COUNT_KEY]: MAX_DEFERRALS })).toBe(true);
    expect(deferralsExhausted({ [DEFERRAL_COUNT_KEY]: MAX_DEFERRALS + 10 })).toBe(true);
  });

  it("terminates: repeated deferral reaches the budget", () => {
    let msg: Record<string, unknown> = { resource: "event", year: 2026 };
    let hops = 0;
    while (!deferralsExhausted(msg) && hops <= MAX_DEFERRALS + 1) {
      msg = nextDeferralPayload(msg);
      hops++;
    }
    expect(deferralsExhausted(msg)).toBe(true);
    expect(hops).toBe(MAX_DEFERRALS);
  });
});
