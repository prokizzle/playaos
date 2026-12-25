import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }));

vi.mock("./client", () => ({ dbAdmin: { execute: mockExecute } }));

import {
  checkRateLimit,
  DEFAULT_KEY_REQUESTS_PER_MINUTE,
  KEY_BUCKET,
  MEMBERS_BUCKET,
  memberBucket,
} from "./rate-limits";

const KEY_ID = "00000000-0000-0000-0000-000000000001";
const LIMIT = 600;
const WINDOW_START_MS = Date.parse("2026-05-01T19:30:00.000Z");

/** Queue the row the api_key_rate_limits upsert returns (postgres-js: a plain array). */
function upsertReturns(requestCount: number, windowStartMs: number = WINDOW_START_MS) {
  mockExecute.mockResolvedValueOnce([
    { bucket: KEY_BUCKET, request_count: requestCount, window_start_ms: windowStartMs },
  ]);
}

beforeEach(() => {
  mockExecute.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-05-01T19:30:10.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DEFAULT_KEY_REQUESTS_PER_MINUTE", () => {
  it("is the default 600 requests/minute per-key abuse limit", () => {
    expect(DEFAULT_KEY_REQUESTS_PER_MINUTE).toBe(600);
  });
});

describe("checkRateLimit", () => {
  it("allows a request under the limit and reports the remaining slots", async () => {
    upsertReturns(1);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: true,
      limit: 600,
      remaining: 599,
      bucket: "key",
    });
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it("allows the 600th request with 0 remaining", async () => {
    upsertReturns(600);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: true,
      limit: 600,
      remaining: 0,
      bucket: "key",
    });
  });

  it("denies the 601st request with retryAfter derived from window_start", async () => {
    // Now is 10s into the window that started at 19:30:00, so it ends in 50s.
    upsertReturns(601);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: false,
      limit: 600,
      retryAfter: 50,
      bucket: "key",
    });
  });

  it("rounds a fractional remainder up, so a client that obeys it never retries early", async () => {
    // 10.5s into the window: 49.5s left. Rounding down would say 49 and the retry would 429 again.
    vi.setSystemTime(new Date("2026-05-01T19:30:10.500Z"));
    upsertReturns(601);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: false,
      limit: 600,
      retryAfter: 50,
      bucket: "key",
    });
  });

  it("rounds a sub-second remainder up to retryAfter 1, never 0", async () => {
    vi.setSystemTime(new Date("2026-05-01T19:30:59.999Z"));
    upsertReturns(601);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: false,
      limit: 600,
      retryAfter: 1,
      bucket: "key",
    });
  });

  it("clamps retryAfter to 1 when the returned window has already ended", async () => {
    // The app clock is ahead of Postgres: window_start is a full window behind.
    vi.setSystemTime(new Date("2026-05-01T19:31:05.000Z"));
    upsertReturns(601);
    await expect(checkRateLimit(KEY_ID, LIMIT)).resolves.toEqual({
      allowed: false,
      limit: 600,
      retryAfter: 1,
      bucket: "key",
    });
  });

  it("throws when the upsert returns no row", async () => {
    mockExecute.mockResolvedValueOnce([]);
    await expect(checkRateLimit(KEY_ID, LIMIT)).rejects.toThrow("[rate-limits] upsert returned no usable row");
  });

  it("throws when the upsert returns a non-numeric request_count", async () => {
    mockExecute.mockResolvedValueOnce([{ bucket: KEY_BUCKET, request_count: "601", window_start_ms: WINDOW_START_MS }]);
    await expect(checkRateLimit(KEY_ID, LIMIT)).rejects.toThrow("[rate-limits] upsert returned no usable row");
  });

  it("throws when window_start is not epoch milliseconds", async () => {
    // A raw timestamptz string is what the driver returns if the SQL cast is lost.
    mockExecute.mockResolvedValueOnce([
      { bucket: KEY_BUCKET, request_count: 601, window_start_ms: "2026-05-01 19:30:00+00" },
    ]);
    await expect(checkRateLimit(KEY_ID, LIMIT)).rejects.toThrow("[rate-limits] upsert returned no usable row");
  });

  it("applies the limit it is given, not the default", async () => {
    upsertReturns(601);
    await expect(checkRateLimit(KEY_ID, 3000)).resolves.toEqual({
      allowed: true,
      limit: 3000,
      remaining: 2399,
      bucket: "key",
    });
    upsertReturns(3001);
    await expect(checkRateLimit(KEY_ID, 3000)).resolves.toEqual({
      allowed: false,
      limit: 3000,
      retryAfter: 50,
      bucket: "key",
    });
  });

  it("counts into api_key_rate_limits keyed by the key id", async () => {
    upsertReturns(1);
    await checkRateLimit(KEY_ID, LIMIT);
    const query = mockExecute.mock.calls[0]?.[0] as { queryChunks: unknown[] };
    const text = JSON.stringify(query.queryChunks);
    expect(text).toContain("INSERT INTO api_key_rate_limits (key_id, bucket, window_start, request_count)");
    expect(text).toContain("ON CONFLICT (key_id, bucket, window_start)");
    expect(text).toContain(KEY_ID);
    expect(text).toContain(`"${KEY_BUCKET}"`);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects a limit of %s without touching the database",
    async (bad) => {
      await expect(checkRateLimit(KEY_ID, bad)).rejects.toThrow("[rate-limits] limit must be a positive integer");
      expect(mockExecute).not.toHaveBeenCalled();
    },
  );

  describe("with several buckets", () => {
    const SUB = "20000000-0000-0000-0000-000000000001";
    const member = memberBucket(SUB);
    const buckets = [
      { name: member, limit: 300 },
      { name: MEMBERS_BUCKET, limit: 3000 },
    ];

    function rows(memberCount: number, membersCount: number) {
      mockExecute.mockResolvedValueOnce([
        { bucket: member, request_count: memberCount, window_start_ms: WINDOW_START_MS },
        { bucket: MEMBERS_BUCKET, request_count: membersCount, window_start_ms: WINDOW_START_MS },
      ]);
    }

    it("counts every bucket in one statement", async () => {
      rows(1, 1);
      await checkRateLimit(KEY_ID, buckets);
      expect(mockExecute).toHaveBeenCalledTimes(1);
      const query = mockExecute.mock.calls[0]?.[0] as { queryChunks: unknown[] } | undefined;
      const text = JSON.stringify(query?.queryChunks);
      expect(text).toContain(member);
      expect(text).toContain(MEMBERS_BUCKET);
    });

    it("reports the tightest bucket when all are under their limits", async () => {
      rows(290, 100);
      await expect(checkRateLimit(KEY_ID, buckets)).resolves.toEqual({
        allowed: true,
        limit: 300,
        remaining: 10,
        bucket: member,
      });
    });

    it("denies when one member is over, naming that bucket", async () => {
      rows(301, 400);
      await expect(checkRateLimit(KEY_ID, buckets)).resolves.toEqual({
        allowed: false,
        limit: 300,
        retryAfter: 50,
        bucket: member,
      });
    });

    it("denies when the members ceiling is over even if this member is not", async () => {
      rows(1, 3001);
      await expect(checkRateLimit(KEY_ID, buckets)).resolves.toEqual({
        allowed: false,
        limit: 3000,
        retryAfter: 50,
        bucket: MEMBERS_BUCKET,
      });
    });

    it("throws when a bucket's row is missing from the upsert result", async () => {
      mockExecute.mockResolvedValueOnce([{ bucket: member, request_count: 1, window_start_ms: WINDOW_START_MS }]);
      await expect(checkRateLimit(KEY_ID, buckets)).rejects.toThrow("[rate-limits] upsert returned no usable row");
    });

    it.each([
      ["no buckets", []],
      [
        "duplicate names",
        [
          { name: "key", limit: 1 },
          { name: "key", limit: 2 },
        ],
      ],
      ["an empty name", [{ name: "", limit: 1 }]],
      ["a name over 64 characters", [{ name: "x".repeat(65), limit: 1 }]],
      ["a bad limit", [{ name: "key", limit: 0 }]],
    ])("rejects %s without touching the database", async (_label, bad) => {
      await expect(checkRateLimit(KEY_ID, bad)).rejects.toThrow("[rate-limits]");
      expect(mockExecute).not.toHaveBeenCalled();
    });
  });

  it("propagates a database failure instead of failing open", async () => {
    mockExecute.mockRejectedValueOnce(new Error("connection refused"));
    await expect(checkRateLimit(KEY_ID, LIMIT)).rejects.toThrow("connection refused");
  });
});
