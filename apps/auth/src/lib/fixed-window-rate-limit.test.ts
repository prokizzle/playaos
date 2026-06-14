import { describe, expect, it } from "vitest";

import { FixedWindowRateLimitStore } from "./fixed-window-rate-limit";

describe("FixedWindowRateLimitStore", () => {
  it("reports a key at limit only after allowed increments", () => {
    const store = new FixedWindowRateLimitStore(2, 60_000, 60_000);
    expect(store.isAtLimit("client-a", 0)).toBe(false);

    store.increment("client-a", 0);
    expect(store.isAtLimit("client-a", 0)).toBe(false);

    store.increment("client-a", 0);
    expect(store.isAtLimit("client-a", 0)).toBe(true);
  });

  it("resets entries after their window elapses", () => {
    const store = new FixedWindowRateLimitStore(1, 60_000, 60_000);
    store.increment("client-a", 0);
    expect(store.isAtLimit("client-a", 0)).toBe(true);

    expect(store.isAtLimit("client-a", 60_001)).toBe(false);
    store.increment("client-a", 60_001);
    expect(store.isAtLimit("client-a", 60_001)).toBe(true);
  });

  it("clear removes all entries", () => {
    const store = new FixedWindowRateLimitStore(1, 60_000, 60_000);
    store.increment("client-a", 0);
    store.clear();

    expect(store.isAtLimit("client-a", 0)).toBe(false);
  });
});
