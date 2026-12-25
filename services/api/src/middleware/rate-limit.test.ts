import type { ApiKeyContext } from "@playa-os/db";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCheckRateLimit, mockCaptureException, mockCaptureMessage, mockLoggerError, mockVerifySupabaseJwt } =
  vi.hoisted(() => ({
    mockCheckRateLimit: vi.fn(),
    mockCaptureException: vi.fn(),
    mockCaptureMessage: vi.fn(),
    mockLoggerError: vi.fn(),
    mockVerifySupabaseJwt: vi.fn(),
  }));

vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  checkRateLimit: mockCheckRateLimit,
}));
vi.mock("@playa-os/auth", () => ({ verifySupabaseJwt: mockVerifySupabaseJwt }));
vi.mock("../lib/sentry", () => ({ captureException: mockCaptureException, captureMessage: mockCaptureMessage }));
vi.mock("../lib/logger", () => ({ logger: { error: mockLoggerError, warn: vi.fn(), info: vi.fn() } }));

import { errorHandler } from "./error-handler";
import { rateLimitByKey } from "./rate-limit";

const ORG_ID = "00000000-0000-0000-0000-000000000001";
const KEY_ID = "10000000-0000-0000-0000-000000000001";

function keyContext(overrides: Partial<ApiKeyContext> = {}): ApiKeyContext {
  return { orgId: ORG_ID, scopes: [], keyId: KEY_ID, rateLimitPerMinute: null, ...overrides };
}

const KEY_600 = [{ name: "key", limit: 600 }];

function buildApp(overrides: Partial<ApiKeyContext> = {}, options: { checkTimeoutMs?: number } = {}) {
  const app = new Hono<{ Variables: { apiKey: ApiKeyContext } }>();
  app.onError(errorHandler);
  // Stand in for apiKeyAuth: pre-populate the apiKey context so rateLimitByKey
  // sees an authenticated request.
  app.use("*", async (c, next) => {
    c.set("apiKey", keyContext(overrides));
    await next();
  });
  app.use("*", rateLimitByKey(options));
  app.get("/ping", (c) => c.json({ ok: true }));
  return app;
}

beforeEach(() => {
  mockVerifySupabaseJwt.mockReset();
  mockCheckRateLimit.mockReset();
  mockCaptureException.mockReset();
  mockCaptureMessage.mockReset();
  mockLoggerError.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimitByKey", () => {
  it("passes through when allowed and adds X-RateLimit-* headers for a finite limit", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 48, bucket: "key" });
    const res = await buildApp().request("/ping");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("600");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("48");
    expect(res.headers.get("Retry-After")).toBeNull();
  });

  it("sends X-RateLimit-Remaining 0 on the last allowed request", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 0, bucket: "key" });
    const res = await buildApp().request("/ping");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("600");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
  });

  it("returns 429 with Retry-After + X-RateLimit-* headers preserved through onError", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 23, limit: 600, bucket: "key" });
    const res = await buildApp().request("/ping");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("23");
    // Greptile flagged that headers set on Context before throw might not
    // survive Hono's onError path. Lock that they do — clients reading 429
    // need limit/remaining to self-throttle without trial-and-error.
    expect(res.headers.get("X-RateLimit-Limit")).toBe("600");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    const body = (await res.json()) as { error: string; code: string; details?: { retryAfter: number } };
    expect(body.code).toBe("RATE_LIMIT");
    expect(body.details?.retryAfter).toBe(23);
  });

  it("does not run the route handler when the limit is exceeded", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 5, limit: 600, bucket: "key" });
    const handler = vi.fn();
    const app = buildApp();
    app.get("/side-effect", (c) => {
      handler();
      return c.json({ ok: true });
    });
    const res = await app.request("/side-effect");
    expect(res.status).toBe(429);
    expect(handler).not.toHaveBeenCalled();
  });

  it("counts against the key id with the default 600/min when the key has no override", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 599, bucket: "key" });
    await buildApp().request("/ping");
    expect(mockCheckRateLimit).toHaveBeenCalledWith(KEY_ID, KEY_600);
  });

  it("uses the key's rate_limit_per_minute override when set", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 3000, remaining: 2999, bucket: "key" });
    const res = await buildApp({ rateLimitPerMinute: 3000 }).request("/ping");
    expect(mockCheckRateLimit).toHaveBeenCalledWith(KEY_ID, [{ name: "key", limit: 3000 }]);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("3000");
  });

  it("sends one Sentry event per denied key per window, not one per refused request", async () => {
    vi.useFakeTimers({ now: new Date("2026-05-01T19:30:10.000Z") });
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 50, limit: 600, bucket: "key" });
    const app = buildApp();
    await app.request("/ping");
    await app.request("/ping");
    await app.request("/ping");
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      "api_key_rate_limited",
      expect.objectContaining({
        fingerprint: ["api-key-rate-limited"],
        extra: expect.objectContaining({ orgId: ORG_ID, keyId: KEY_ID, limit: 600 }),
      }),
    );
  });

  it("counts at most once when rateLimitByKey is stacked (PLA-1207)", async () => {
    mockCheckRateLimit.mockResolvedValue({ allowed: true, limit: 600, remaining: 599, bucket: "key" });
    const app = new Hono<{ Variables: { apiKey: ApiKeyContext; rateLimitApplied?: boolean } }>();
    app.onError(errorHandler);
    app.use("*", async (c, next) => {
      c.set("apiKey", keyContext());
      await next();
    });
    app.use("*", rateLimitByKey());
    app.use("*", rateLimitByKey());
    app.use("*", rateLimitByKey());
    app.get("/ping", (c) => c.json({ ok: true }));

    const res = await app.request("/ping");
    expect(res.status).toBe(200);
    expect(mockCheckRateLimit).toHaveBeenCalledTimes(1);
  });

  describe("deny cache", () => {
    it("refuses later requests in the same window without calling checkRateLimit", async () => {
      vi.useFakeTimers({ now: new Date("2026-05-01T19:30:10.000Z") });
      mockCheckRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 50, limit: 600, bucket: "key" });
      const app = buildApp();

      expect((await app.request("/ping")).status).toBe(429);

      vi.setSystemTime(new Date("2026-05-01T19:30:30.500Z"));
      const res = await app.request("/ping");
      expect(res.status).toBe(429);
      // 50s window end minus 20.5s elapsed: 29.5s left, rounded up.
      expect(res.headers.get("Retry-After")).toBe("30");
      expect(res.headers.get("X-RateLimit-Limit")).toBe("600");
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
      expect(mockCheckRateLimit).toHaveBeenCalledTimes(1);
    });

    it("checks the database again once the cached window has ended", async () => {
      vi.useFakeTimers({ now: new Date("2026-05-01T19:30:10.000Z") });
      mockCheckRateLimit
        .mockResolvedValueOnce({ allowed: false, retryAfter: 50, limit: 600, bucket: "key" })
        .mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 599, bucket: "key" });
      const app = buildApp();

      expect((await app.request("/ping")).status).toBe(429);

      vi.setSystemTime(new Date("2026-05-01T19:31:00.000Z"));
      const res = await app.request("/ping");
      expect(res.status).toBe(200);
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("599");
      expect(mockCheckRateLimit).toHaveBeenCalledTimes(2);
    });

    it("does not block a different key of the same org", async () => {
      mockCheckRateLimit
        .mockResolvedValueOnce({ allowed: false, retryAfter: 50, limit: 600, bucket: "key" })
        .mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 10, bucket: "key" });
      let keyId = KEY_ID;
      const app = new Hono<{ Variables: { apiKey: ApiKeyContext } }>();
      app.onError(errorHandler);
      app.use("*", async (c, next) => {
        c.set("apiKey", keyContext({ keyId }));
        await next();
      });
      app.use("*", rateLimitByKey());
      app.get("/ping", (c) => c.json({ ok: true }));

      expect((await app.request("/ping")).status).toBe(429);
      keyId = "10000000-0000-0000-0000-000000000002";
      expect((await app.request("/ping")).status).toBe(200);
      expect(mockCheckRateLimit).toHaveBeenLastCalledWith(keyId, KEY_600);
    });
  });

  describe("member buckets", () => {
    const SUB = "20000000-0000-0000-0000-000000000001";

    function memberRequest(app: ReturnType<typeof buildApp>) {
      return app.request("/ping", { headers: { "X-PlayaOS-Member-Token": "member-jwt" } });
    }

    it("counts a verified member in their own bucket plus the members ceiling, not the key bucket", async () => {
      mockVerifySupabaseJwt.mockResolvedValueOnce({ ok: true, claims: { sub: SUB } });
      mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 300, remaining: 299, bucket: `member:${SUB}` });
      const res = await memberRequest(buildApp({ rateLimitPerMinute: 3000 }));
      expect(res.headers.get("X-RateLimit-Limit")).toBe("300");
      expect(mockCheckRateLimit).toHaveBeenCalledWith(KEY_ID, [
        { name: `member:${SUB}`, limit: 300 },
        { name: "members", limit: 15000 },
      ]);
    });

    it("counts a request with an invalid member token in the key bucket", async () => {
      mockVerifySupabaseJwt.mockResolvedValueOnce({ ok: false, reason: "invalid_signature" });
      mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 599, bucket: "key" });
      await memberRequest(buildApp());
      expect(mockCheckRateLimit).toHaveBeenCalledWith(KEY_ID, KEY_600);
    });

    it("counts in the key bucket when the verifier throws", async () => {
      mockVerifySupabaseJwt.mockRejectedValueOnce(new Error("jwks down"));
      mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 599, bucket: "key" });
      expect((await memberRequest(buildApp())).status).toBe(200);
      expect(mockCheckRateLimit).toHaveBeenCalledWith(KEY_ID, KEY_600);
    });

    it("keeps serving the key bucket while one member's bucket is denied", async () => {
      vi.useFakeTimers({ now: new Date("2026-05-01T19:30:10.000Z") });
      mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: { sub: SUB } });
      mockCheckRateLimit
        .mockResolvedValueOnce({ allowed: false, limit: 300, retryAfter: 50, bucket: `member:${SUB}` })
        .mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 10, bucket: "key" });
      const app = buildApp();

      expect((await memberRequest(app)).status).toBe(429);
      // Refused from the deny cache: no second database call for that member.
      expect((await memberRequest(app)).status).toBe(429);
      expect(mockCheckRateLimit).toHaveBeenCalledTimes(1);

      expect((await app.request("/ping")).status).toBe(200);
      expect(mockCaptureMessage).toHaveBeenCalledWith(
        "api_key_rate_limited",
        expect.objectContaining({ extra: expect.objectContaining({ bucket: "member" }) }),
      );
      // The member's id is never sent to Sentry.
      expect(JSON.stringify(mockCaptureMessage.mock.calls)).not.toContain(SUB);
    });

    it("leaves the verification on the context for memberAuth", async () => {
      const result = { ok: true, claims: { sub: SUB } };
      mockVerifySupabaseJwt.mockResolvedValueOnce(result);
      mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 300, remaining: 299, bucket: `member:${SUB}` });
      let seen: unknown;
      const app = buildApp();
      app.get("/seen", (c) => {
        seen = c.get("memberTokenVerification");
        return c.json({ ok: true });
      });
      await app.request("/seen", { headers: { "X-PlayaOS-Member-Token": "member-jwt" } });
      expect(seen).toEqual({ token: "member-jwt", result });
    });
  });

  describe("when the rate-limit check fails", () => {
    it("counts the request in memory instead of passing it unchecked", async () => {
      mockCheckRateLimit.mockRejectedValue(new Error("statement timeout"));
      const app = buildApp({ rateLimitPerMinute: 2 });
      const first = await app.request("/ping");
      expect(first.status).toBe(200);
      expect(first.headers.get("X-RateLimit-Limit")).toBe("2");
      expect(first.headers.get("X-RateLimit-Remaining")).toBe("1");
      expect((await app.request("/ping")).status).toBe(200);
      const third = await app.request("/ping");
      expect(third.status).toBe(429);
      expect(Number(third.headers.get("Retry-After"))).toBeGreaterThan(0);
    });

    it("falls back the same way when the check is slower than the timeout", async () => {
      mockCheckRateLimit.mockImplementation(() => new Promise(() => undefined));
      const res = await buildApp({}, { checkTimeoutMs: 5 }).request("/ping");
      expect(res.status).toBe(200);
      expect(res.headers.get("X-RateLimit-Remaining")).toBe("599");
      expect(mockLoggerError).toHaveBeenCalledWith(
        expect.objectContaining({ event: "rate_limit_check_failed", reason: "timeout", fallback: "in_memory" }),
      );
    });

    it("logs rate_limit_check_failed and reports to Sentry under its own tag and fingerprint", async () => {
      const err = new Error("statement timeout");
      mockCheckRateLimit.mockRejectedValueOnce(err);
      await buildApp().request("/ping");
      expect(mockLoggerError).toHaveBeenCalledWith(
        expect.objectContaining({ event: "rate_limit_check_failed", reason: "error", orgId: ORG_ID, keyId: KEY_ID }),
      );
      expect(mockCaptureException).toHaveBeenCalledWith(
        err,
        expect.objectContaining({ orgId: ORG_ID, keyId: KEY_ID }),
        { area: "rate_limit_check" },
        ["rate-limit-check-failed"],
      );
    });

    it("reports a sustained failure at most once per 10 seconds per instance", async () => {
      vi.useFakeTimers({ now: new Date("2026-05-01T19:30:10.000Z") });
      mockCheckRateLimit.mockRejectedValue(new Error("pool timeout"));
      const app = buildApp();
      for (let i = 0; i < 5; i++) await app.request("/ping");
      expect(mockCaptureException).toHaveBeenCalledTimes(1);

      vi.setSystemTime(new Date("2026-05-01T19:30:20.000Z"));
      await app.request("/ping");
      expect(mockCaptureException).toHaveBeenCalledTimes(2);
      expect(mockLoggerError).toHaveBeenLastCalledWith(expect.objectContaining({ suppressed: 4 }));
    });

    it("counts at most once even after a failure when stacked", async () => {
      mockCheckRateLimit.mockRejectedValue(new Error("statement timeout"));
      const app = new Hono<{ Variables: { apiKey: ApiKeyContext; rateLimitApplied?: boolean } }>();
      app.use("*", async (c, next) => {
        c.set("apiKey", keyContext());
        await next();
      });
      app.use("*", rateLimitByKey());
      app.use("*", rateLimitByKey());
      app.get("/ping", (c) => c.json({ ok: true }));
      expect((await app.request("/ping")).status).toBe(200);
      expect(mockCheckRateLimit).toHaveBeenCalledTimes(1);
    });
  });
});
