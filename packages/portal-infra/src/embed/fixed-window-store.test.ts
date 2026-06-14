import { describe, expect, it } from "vitest";

import { FixedWindowStore } from "./fixed-window-store";

describe("FixedWindowStore", () => {
  it("tracks limits per key", () => {
    const store = new FixedWindowStore(1, 60_000, 60_000);
    store.increment("a", 0);

    expect(store.isAtLimit("a", 0)).toBe(true);
    expect(store.isAtLimit("b", 0)).toBe(false);
  });

  it("resets after the window elapses", () => {
    const store = new FixedWindowStore(1, 60_000, 60_000);
    store.increment("a", 0);

    expect(store.isAtLimit("a", 60_001)).toBe(false);
  });
});
