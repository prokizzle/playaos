import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }));

vi.mock("./client", () => ({ db: { execute: mockExecute } }));

import { checkRateLimit } from "./rate-limits";

const ORG_ID = "00000000-0000-0000-0000-000000000001";

beforeEach(() => {
  mockExecute.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

function mockCount(n: number) {
  // postgres-js RowList is an array-like, not { rows: [...] }.
  mockExecute.mockResolvedValueOnce([{ request_count: n }]);
}

describe("checkRateLimit", () => {
  it("network tier short-circuits without touching the DB", async () => {
    const decision = await checkRateLimit(ORG_ID, "network");
    expect(decision.allowed).toBe(true);
    expect(decision.limit).toBeNull();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("treats an unrecognized plan as unlimited rather than failing closed", async () => {
    const decision = await checkRateLimit(ORG_ID, "enterprise-future-tier");
    expect(decision.allowed).toBe(true);
    expect(decision.limit).toBeNull();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("free tier allows the first 60 requests in a window", async () => {
    mockCount(60);
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision).toMatchObject({ allowed: true, limit: 60, count: 60 });
    expect(decision.retryAfter).toBeUndefined();
  });

  it("free tier rejects the 61st request with Retry-After", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:42.000Z"));
    mockCount(61);
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision.allowed).toBe(false);
    expect(decision.limit).toBe(60);
    expect(decision.count).toBe(61);
    // 19:30:42 → next window opens at 19:31:00, so 18s until reset.
    expect(decision.retryAfter).toBe(18);
  });

  it("camp tier allows the first 600 requests and rejects the 601st", async () => {
    mockCount(600);
    const allowed = await checkRateLimit(ORG_ID, "camp");
    expect(allowed.allowed).toBe(true);

    mockCount(601);
    const rejected = await checkRateLimit(ORG_ID, "camp");
    expect(rejected.allowed).toBe(false);
    expect(rejected.limit).toBe(600);
  });

  it("retryAfter is at least 1 second even at the very end of the window", async () => {
    vi.useFakeTimers();
    // Set time to 1ms before the next window — naive math would round down to 0.
    vi.setSystemTime(new Date("2026-05-01T19:30:59.999Z"));
    mockCount(1000);
    const decision = await checkRateLimit(ORG_ID, "free");
    expect(decision.retryAfter).toBe(1);
  });

  it("uses the same window for clock times inside the same minute", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T19:30:10.000Z"));
    mockCount(1);
    await checkRateLimit(ORG_ID, "free");
    const firstSql = mockExecute.mock.calls[0][0];

    vi.setSystemTime(new Date("2026-05-01T19:30:50.000Z"));
    mockCount(2);
    await checkRateLimit(ORG_ID, "free");
    const secondSql = mockExecute.mock.calls[1][0];

    // Both invocations should produce the same INSERT (same window_start = 19:30:00).
    expect(JSON.stringify(firstSql)).toContain("2026-05-01T19:30:00.000Z");
    expect(JSON.stringify(secondSql)).toContain("2026-05-01T19:30:00.000Z");
  });
});
