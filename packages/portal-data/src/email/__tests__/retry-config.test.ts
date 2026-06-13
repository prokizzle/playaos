import { describe, expect, it } from "vitest";

import { getBackoffDelay, getNextRetryAt, MAX_RETRIES, RETRY_BACKOFF_MS } from "../retry-config";

describe("RETRY_BACKOFF_MS", () => {
  it("has 6 tiers matching the backoff schedule", () => {
    expect(RETRY_BACKOFF_MS).toHaveLength(6);
    expect(RETRY_BACKOFF_MS[0]).toBe(60_000);
    expect(RETRY_BACKOFF_MS[5]).toBe(86_400_000);
  });
});

describe("getBackoffDelay", () => {
  it("returns jittered delay for the first retry", () => {
    // Run many times to verify jitter bounds
    for (let i = 0; i < 100; i++) {
      const delay = getBackoffDelay(0);
      expect(delay).toBeGreaterThanOrEqual(30_000); // 50% of 60s
      expect(delay).toBeLessThanOrEqual(90_000); // 150% of 60s
    }
  });

  it("returns jittered delay for all 6 backoff tiers", () => {
    const tiers = [
      { retryCount: 0, min: 30_000, max: 90_000 }, // 1 min
      { retryCount: 1, min: 150_000, max: 450_000 }, // 5 min
      { retryCount: 2, min: 450_000, max: 1_350_000 }, // 15 min
      { retryCount: 3, min: 1_800_000, max: 5_400_000 }, // 1 hour
      { retryCount: 4, min: 10_800_000, max: 32_400_000 }, // 6 hours
      { retryCount: 5, min: 43_200_000, max: 129_600_000 }, // 24 hours
    ];
    for (const { retryCount, min, max } of tiers) {
      expect(getBackoffDelay(retryCount)).toBeGreaterThanOrEqual(min);
      expect(getBackoffDelay(retryCount)).toBeLessThanOrEqual(max);
    }
  });

  it("returns -1 when retry count exceeds MAX_RETRIES", () => {
    expect(getBackoffDelay(6)).toBe(-1);
    expect(getBackoffDelay(10)).toBe(-1);
  });
});

describe("getNextRetryAt", () => {
  it("returns a future ISO timestamp", () => {
    const ts = getNextRetryAt(0);
    expect(ts).toBeTruthy();
    expect(new Date(ts!).getTime()).toBeGreaterThan(Date.now() - 1000);
  });

  it("returns null when max retries exceeded", () => {
    expect(getNextRetryAt(MAX_RETRIES)).toBeNull();
    expect(getNextRetryAt(10)).toBeNull();
  });
});
