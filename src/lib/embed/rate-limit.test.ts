import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  _clearRateLimitStoresForTests,
  ANON_EMBED_RATE_LIMIT_MAX_PER_IP,
  ANON_EMBED_RATE_LIMIT_WINDOW_MS_PER_IP,
  checkAnonymousEmbedRateLimit,
  checkEmbedRateLimit,
  EMBED_RATE_LIMIT_MAX,
  EMBED_RATE_LIMIT_WINDOW_MS,
} from "./rate-limit";

describe("checkEmbedRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows the first request for a new org", () => {
    expect(checkEmbedRateLimit("org-new")).toBe(true);
  });

  it("allows up to EMBED_RATE_LIMIT_MAX requests within the window", () => {
    const key = `key-${Date.now()}-max`;
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX; i++) {
      expect(checkEmbedRateLimit(key)).toBe(true);
    }
  });

  it("rejects the request after EMBED_RATE_LIMIT_MAX in the same window", () => {
    const key = `key-${Date.now()}-exceed`;
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX; i++) {
      checkEmbedRateLimit(key);
    }
    expect(checkEmbedRateLimit(key)).toBe(false);
  });

  it("allows requests again after the window elapses", () => {
    const key = `key-${Date.now()}-reset`;
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX; i++) {
      checkEmbedRateLimit(key);
    }
    expect(checkEmbedRateLimit(key)).toBe(false);

    // Advance past the window
    vi.advanceTimersByTime(EMBED_RATE_LIMIT_WINDOW_MS + 1);
    expect(checkEmbedRateLimit(key)).toBe(true);
  });

  it("isolates limits per org — one org hitting the limit does not affect others", () => {
    const keyA = `key-${Date.now()}-a`;
    const keyB = `key-${Date.now()}-b`;
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX; i++) {
      checkEmbedRateLimit(keyA);
    }
    expect(checkEmbedRateLimit(keyA)).toBe(false);
    expect(checkEmbedRateLimit(keyB)).toBe(true);
  });

  it("EMBED_RATE_LIMIT_MAX is 60 (PLA-402 requirement)", () => {
    expect(EMBED_RATE_LIMIT_MAX).toBe(60);
  });

  it("EMBED_RATE_LIMIT_WINDOW_MS is 1 minute", () => {
    expect(EMBED_RATE_LIMIT_WINDOW_MS).toBe(60_000);
  });
});

describe("checkAnonymousEmbedRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _clearRateLimitStoresForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    _clearRateLimitStoresForTests();
  });

  it("allows the first request for a new (org, ip) pair", () => {
    expect(checkAnonymousEmbedRateLimit("org-1", "1.1.1.1")).toBe(true);
  });

  it("allows up to ANON_EMBED_RATE_LIMIT_MAX_PER_IP requests within the window", () => {
    for (let i = 0; i < ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      expect(checkAnonymousEmbedRateLimit("org-burst", "2.2.2.2")).toBe(true);
    }
  });

  it("rejects when the per-IP bucket is exhausted but the per-org bucket has capacity", () => {
    for (let i = 0; i < ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      checkAnonymousEmbedRateLimit("org-ip-exhaust", "3.3.3.3");
    }
    expect(checkAnonymousEmbedRateLimit("org-ip-exhaust", "3.3.3.3")).toBe(false);
    // A different IP submitting to the same org still has its own IP bucket.
    expect(checkAnonymousEmbedRateLimit("org-ip-exhaust", "3.3.3.4")).toBe(true);
  });

  it("rejects when the per-org bucket is exhausted even from a fresh IP", () => {
    // Saturate the per-org bucket via the existing per-org function.
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX; i++) {
      checkEmbedRateLimit("org-saturated");
    }
    expect(checkAnonymousEmbedRateLimit("org-saturated", "4.4.4.4")).toBe(false);
  });

  it("does NOT consume per-org capacity when the request is rejected by the per-IP bucket", () => {
    // Use 20 requests from one IP to exhaust its per-IP bucket. Per-org now sits at 20/60.
    for (let i = 0; i < ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      checkAnonymousEmbedRateLimit("org-no-double-count", "5.5.5.5");
    }
    expect(checkAnonymousEmbedRateLimit("org-no-double-count", "5.5.5.5")).toBe(false);

    // Now hammer the same org from 40 distinct IPs (one request each). Each call
    // gets a fresh per-IP bucket, so the only constraint is per-org capacity.
    // If the prior rejection had double-counted per-org, the org bucket would
    // already be past 20 and these calls would start rejecting before 40 succeed.
    for (let i = 0; i < EMBED_RATE_LIMIT_MAX - ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      const ip = `10.0.${Math.floor(i / 256)}.${i % 256}`;
      expect(checkAnonymousEmbedRateLimit("org-no-double-count", ip)).toBe(true);
    }

    // 61st total request to the org (any IP) must now be rejected — per-org is at the cap.
    expect(checkAnonymousEmbedRateLimit("org-no-double-count", "11.0.0.1")).toBe(false);
  });

  it("isolates buckets across orgs — saturating (orgA, ip) does not block (orgB, ip)", () => {
    for (let i = 0; i < ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      checkAnonymousEmbedRateLimit("org-a", "6.6.6.6");
    }
    expect(checkAnonymousEmbedRateLimit("org-a", "6.6.6.6")).toBe(false);
    expect(checkAnonymousEmbedRateLimit("org-b", "6.6.6.6")).toBe(true);
  });

  it("allows requests again after the per-IP window elapses", () => {
    for (let i = 0; i < ANON_EMBED_RATE_LIMIT_MAX_PER_IP; i++) {
      checkAnonymousEmbedRateLimit("org-reset", "7.7.7.7");
    }
    expect(checkAnonymousEmbedRateLimit("org-reset", "7.7.7.7")).toBe(false);

    vi.advanceTimersByTime(ANON_EMBED_RATE_LIMIT_WINDOW_MS_PER_IP + 1);
    expect(checkAnonymousEmbedRateLimit("org-reset", "7.7.7.7")).toBe(true);
  });

  it("ANON_EMBED_RATE_LIMIT_MAX_PER_IP is 20", () => {
    expect(ANON_EMBED_RATE_LIMIT_MAX_PER_IP).toBe(20);
  });

  it("ANON_EMBED_RATE_LIMIT_WINDOW_MS_PER_IP is 1 minute", () => {
    expect(ANON_EMBED_RATE_LIMIT_WINDOW_MS_PER_IP).toBe(60_000);
  });
});
