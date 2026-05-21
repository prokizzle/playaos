// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  bumpLoopCounter,
  clearLoopCounter,
  LOOP_COUNTER_KEY,
  LOOP_MAX,
  LOOP_WINDOW_MS,
  readLoopCounter,
} from "./loop-counter";

describe("loop-counter", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  describe("bumpLoopCounter", () => {
    it("returns 1 on first bump for a slug", () => {
      expect(bumpLoopCounter("brc", 1000)).toBe(1);
    });

    it("accumulates within the window for the same slug", () => {
      bumpLoopCounter("brc", 1000);
      expect(bumpLoopCounter("brc", 1500)).toBe(2);
      expect(bumpLoopCounter("brc", 2000)).toBe(3);
    });

    it("resets when a different slug is bumped", () => {
      bumpLoopCounter("brc", 1000);
      bumpLoopCounter("brc", 1500);
      expect(bumpLoopCounter("waffles", 2000)).toBe(1);
    });

    it("resets once the window elapses on the same slug", () => {
      bumpLoopCounter("brc", 0);
      expect(bumpLoopCounter("brc", LOOP_WINDOW_MS - 1)).toBe(2);
      expect(bumpLoopCounter("brc", LOOP_WINDOW_MS)).toBe(1);
    });

    it("crosses LOOP_MAX on the third consecutive bump", () => {
      bumpLoopCounter("brc", 0);
      bumpLoopCounter("brc", 1000);
      const third = bumpLoopCounter("brc", 2000);
      expect(third).toBeGreaterThan(LOOP_MAX);
    });
  });

  describe("readLoopCounter", () => {
    it("returns null when storage is empty", () => {
      expect(readLoopCounter()).toBeNull();
    });

    it("returns the stored counter inside the window", () => {
      bumpLoopCounter("brc", 1000);
      expect(readLoopCounter(1500)).toEqual({ slug: "brc", count: 1, firstAt: 1000 });
    });

    it("auto-purges entries past the window", () => {
      bumpLoopCounter("brc", 0);
      expect(readLoopCounter(LOOP_WINDOW_MS)).toBeNull();
    });

    it("removes the stale entry from sessionStorage when it ages out", () => {
      bumpLoopCounter("brc", 0);
      expect(window.sessionStorage.getItem(LOOP_COUNTER_KEY)).not.toBeNull();
      readLoopCounter(LOOP_WINDOW_MS);
      expect(window.sessionStorage.getItem(LOOP_COUNTER_KEY)).toBeNull();
    });

    it("returns null when stored JSON has wrong shape", () => {
      window.sessionStorage.setItem(LOOP_COUNTER_KEY, JSON.stringify({ slug: "brc" }));
      expect(readLoopCounter()).toBeNull();
    });

    it("returns null when stored value is unparseable", () => {
      window.sessionStorage.setItem(LOOP_COUNTER_KEY, "not-json");
      expect(readLoopCounter()).toBeNull();
    });
  });

  describe("clearLoopCounter", () => {
    it("wipes the counter", () => {
      bumpLoopCounter("brc", 1000);
      clearLoopCounter();
      expect(readLoopCounter(1500)).toBeNull();
    });

    it("is a no-op when nothing is stored", () => {
      expect(() => clearLoopCounter()).not.toThrow();
    });
  });
});
