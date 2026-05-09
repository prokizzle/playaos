import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkEmbedRateLimit, EMBED_RATE_LIMIT_MAX, EMBED_RATE_LIMIT_WINDOW_MS } from "./rate-limit";

describe("checkEmbedRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows the first request for a new camp key", () => {
    expect(checkEmbedRateLimit("camp-key-new")).toBe(true);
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

  it("isolates limits per camp key — one key hitting the limit does not affect others", () => {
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
