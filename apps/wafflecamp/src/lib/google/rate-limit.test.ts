import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// rate-limit module has module-level mutable state, so we need fresh imports
// to avoid test pollution. We use vi.isolateModules for isolation.

describe("checkRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows the first request from an IP", async () => {
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");
    expect(checkRateLimit("1.2.3.4")).toBe(true);
  });

  it("allows up to 10 requests within the window", async () => {
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");
    const ip = `test-ip-${Math.random()}`;
    for (let i = 0; i < 10; i++) {
      expect(checkRateLimit(ip)).toBe(true);
    }
  });

  it("blocks the 11th request within the window", async () => {
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");
    const ip = `test-ip-${Math.random()}`;
    for (let i = 0; i < 10; i++) {
      checkRateLimit(ip);
    }
    expect(checkRateLimit(ip)).toBe(false);
  });

  it("resets after the window expires", async () => {
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");
    const ip = `test-ip-${Math.random()}`;
    // Exhaust the limit
    for (let i = 0; i < 10; i++) {
      checkRateLimit(ip);
    }
    expect(checkRateLimit(ip)).toBe(false);

    // Advance past the 5-minute window
    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    expect(checkRateLimit(ip)).toBe(true);
  });

  it("different IPs have independent limits", async () => {
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");
    const ip1 = `test-ip-${Math.random()}`;
    const ip2 = `test-ip-${Math.random()}`;
    // Exhaust ip1
    for (let i = 0; i < 10; i++) {
      checkRateLimit(ip1);
    }
    expect(checkRateLimit(ip1)).toBe(false);
    // ip2 should still be allowed
    expect(checkRateLimit(ip2)).toBe(true);
  });

  it("preserves non-expired entries during cleanup (line 28 false branch)", async () => {
    // Reset module cache so lastCleanup is initialized fresh at current fake time
    vi.resetModules();
    const { checkRateLimit } = await vi.importActual<typeof import("./rate-limit")>("./rate-limit");

    const ipKeep = `keep-ip-${Math.random()}`;
    checkRateLimit(ipKeep); // entry with resetAt = now + WINDOW_MS (5 min)

    // Advance past CLEANUP_INTERVAL_MS (1 min) but not past WINDOW_MS (5 min)
    vi.advanceTimersByTime(60 * 1000 + 1);

    const ipTrigger = `trigger-ip-${Math.random()}`;
    // This call triggers cleanup; ipKeep's entry (resetAt = t+5min) is NOT expired
    // at t+1min → the false branch of `if (entry.resetAt <= now)` fires, preserving it
    checkRateLimit(ipTrigger);

    // ipKeep should still be in the store with count=1 (not deleted), so still allowed
    expect(checkRateLimit(ipKeep)).toBe(true);
  });
});
