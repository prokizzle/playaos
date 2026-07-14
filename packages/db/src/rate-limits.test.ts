import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }));

vi.mock("./client", () => ({ dbAdmin: { execute: mockExecute } }));

import { checkRateLimit, type RateLimitDecision } from "./rate-limits";

const ORG_ID = "00000000-0000-0000-0000-000000000001";

beforeEach(() => {
  mockExecute.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("checkRateLimit", () => {
  it("network tier short-circuits without touching the DB", async () => {
    const decision = await checkRateLimit(ORG_ID, "network");
    expect(decision.allowed).toBe(true);
    expect(decision.limit).toBeNull();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("free tier is unlimited without touching the DB", async () => {
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toEqual({ allowed: true, limit: null });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("camp tier is also unlimited", async () => {
    const decision = await checkRateLimit(ORG_ID, "camp");
    expect(decision).toEqual({ allowed: true, limit: null });
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("remains unlimited at the end of a window", async () => {
    vi.useFakeTimers();
    // Set time to 1ms before the next window — naive math would round down to 0.
    vi.setSystemTime(new Date("2026-05-01T19:30:59.999Z"));
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toEqual({ allowed: true, limit: null });
  });

  it("does not query Postgres for unlimited tiers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:10.000Z"));
    await checkRateLimit(ORG_ID, "free");
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("does not derive retryAfter for unlimited tiers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:42.000Z"));
    // Simulate Postgres returning window_start = start of the current minute.
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toEqual({ allowed: true, limit: null });
  });

  it("returns the unlimited decision shape", async () => {
    // Type narrowing test: after narrowing on `allowed`, TS should know exactly
    // which fields are available. This test verifies the runtime shape matches.
    const allow = await checkRateLimit(ORG_ID, "free");
    expect(allow.allowed).toBe(true);
    expect(allow.limit).toBeNull();
  });
});

describe("RateLimitDecision type shape", () => {
  it("unlimited result has no retryAfter", async () => {
    const decision: RateLimitDecision = await checkRateLimit(ORG_ID, "free");
    expect(decision.limit).toBeNull();
    expect("retryAfter" in decision).toBe(false);
  });

  it("unlimited result has no remaining", async () => {
    const decision: RateLimitDecision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toEqual({ allowed: true, limit: null });
  });
});
