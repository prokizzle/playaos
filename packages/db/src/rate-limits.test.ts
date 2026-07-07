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

// Simulate the Postgres upsert returning both count and window_start (PLA-414).
// postgres-js RowList is an array-like, not { rows: [...] }.
function mockCount(n: number, windowStart: Date = new Date()) {
  mockExecute.mockResolvedValueOnce([{ request_count: n, window_start: windowStart }]);
}

describe("checkRateLimit", () => {
  it("network tier short-circuits without touching the DB", async () => {
    const decision = await checkRateLimit(ORG_ID, "network");
    expect(decision.allowed).toBe(true);
    expect(decision.limit).toBeNull();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("free tier allows the first 60 requests in a window", async () => {
    mockCount(60);
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toMatchObject({ allowed: true, limit: 60, remaining: 0 });
  });

  it("free tier rejects the 61st request with Retry-After", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:42.000Z"));
    mockCount(61, new Date("2026-05-01T19:30:00.000Z"));
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.limit).toBe(60);
      // window_start=19:30:00 + 60s = 19:31:00; node clock=19:30:42 → 18s until reset.
      expect(decision.retryAfter).toBe(18);
    }
  });

  it("camp tier allows the first 600 requests and rejects the 601st", async () => {
    mockCount(600);
    const allowed = await checkRateLimit(ORG_ID, "camp");
    expect(allowed.allowed).toBe(true);

    mockCount(601);
    const rejected = await checkRateLimit(ORG_ID, "camp");
    expect(rejected.allowed).toBe(false);
    if (!rejected.allowed) expect(rejected.limit).toBe(600);
  });

  it("retryAfter is at least 1 second even at the very end of the window", async () => {
    vi.useFakeTimers();
    // Set time to 1ms before the next window — naive math would round down to 0.
    vi.setSystemTime(new Date("2026-05-01T19:30:59.999Z"));
    mockCount(1000, new Date("2026-05-01T19:30:00.000Z"));
    const decision = await checkRateLimit(ORG_ID, "free");
    if (!decision.allowed) expect(decision.retryAfter).toBe(1);
  });

  it("uses Postgres date_trunc for window computation — no JS timestamp passed to DB", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:10.000Z"));
    mockCount(1, new Date("2026-05-01T19:30:00.000Z"));
    await checkRateLimit(ORG_ID, "free");
    const sqlQuery = mockExecute.mock.calls[0][0];

    // window_start is computed by Postgres (date_trunc('minute', now()));
    // no JS-side timestamp is interpolated into the query.
    expect(JSON.stringify(sqlQuery)).toContain("date_trunc");
    expect(JSON.stringify(sqlQuery)).not.toContain("2026-05-01T19:30:00.000Z");
  });

  it("derives retryAfter from Postgres window_start, not Node clock alone", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:42.000Z"));
    // Simulate Postgres returning window_start = start of the current minute.
    mockCount(61, new Date("2026-05-01T19:30:00.000Z"));
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      // window_start + 60s = 19:31:00; now = 19:30:42 → 18s
      expect(decision.retryAfter).toBe(18);
    }
  });

  it("discriminator narrows correctly — allowed branch exposes remaining, denied branch exposes retryAfter", async () => {
    // Type narrowing test: after narrowing on `allowed`, TS should know exactly
    // which fields are available. This test verifies the runtime shape matches.
    mockCount(10);
    const allow = await checkRateLimit(ORG_ID, "free");
    expect(allow.allowed).toBe(true);
    if (allow.allowed && allow.limit !== null) {
      // Only accessible after narrowing — `remaining` is not on the `limit: null` branch
      expect(typeof allow.remaining).toBe("number");
    }

    mockCount(9999);
    const deny = await checkRateLimit(ORG_ID, "free");
    expect(deny.allowed).toBe(false);
    if (!deny.allowed) {
      expect(typeof deny.retryAfter).toBe("number");
      // `remaining` is not on the denied branch — verify the shape
      expect("remaining" in deny).toBe(false);
    }
  });
});

describe("RateLimitDecision type shape", () => {
  it("allowed+limited result has no retryAfter", async () => {
    mockCount(1);
    const decision: RateLimitDecision = await checkRateLimit(ORG_ID, "free");
    // Runtime check that `retryAfter` is absent from allowed responses
    expect("retryAfter" in decision).toBe(false);
  });

  it("denied result has no remaining", async () => {
    mockCount(9999);
    const decision: RateLimitDecision = await checkRateLimit(ORG_ID, "free");
    expect("remaining" in decision).toBe(false);
  });
});
