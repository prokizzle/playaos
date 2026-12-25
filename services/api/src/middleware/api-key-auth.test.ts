import { type ApiKeyContext, InvalidApiKeyError } from "@playa-os/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockValidateApiKey, mockCaptureMessage, mockLoggerWarn } = vi.hoisted(() => ({
  mockValidateApiKey: vi.fn(),
  mockCaptureMessage: vi.fn(),
  mockLoggerWarn: vi.fn(),
}));

vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  validateApiKey: mockValidateApiKey,
}));
vi.mock("../lib/sentry", () => ({ captureException: vi.fn(), captureMessage: mockCaptureMessage }));
vi.mock("../lib/logger", () => ({ logger: { error: vi.fn(), warn: mockLoggerWarn, info: vi.fn() } }));

import { apiKeyAuth } from "./api-key-auth";
import { createApiKeyAuthThrottle } from "./api-key-auth-throttle";
import { errorHandler } from "./error-handler";

const GOOD_KEY = `pk_live_${"a".repeat(48)}`;
const BAD_KEY = `pk_live_${"b".repeat(48)}`;
const ATTACKER = "203.0.113.66";
const CAMP_SITE = "198.51.100.10";
const CTX: ApiKeyContext = { orgId: "org-1", scopes: [], keyId: "key-1", rateLimitPerMinute: null };

function buildApp(maxFailures = 3, maxKeyFailures = maxFailures) {
  const app = new Hono();
  app.onError(errorHandler);
  app.use("*", apiKeyAuth({ throttle: createApiKeyAuthThrottle({ maxFailures, maxKeyFailures, windowMs: 300_000 }) }));
  app.get("/ping", (c) => c.json({ keyId: c.get("apiKey").keyId }));
  return app;
}

function call(app: Hono, ip: string, key?: string, path = "/ping") {
  const headers: Record<string, string> = { "x-real-ip": ip };
  if (key !== undefined) headers.Authorization = `Bearer ${key}`;
  return app.request(path, { headers });
}

beforeEach(() => {
  mockValidateApiKey.mockReset();
  mockCaptureMessage.mockReset();
  mockLoggerWarn.mockReset();
  mockValidateApiKey.mockImplementation(async (raw: string) => {
    if (raw === GOOD_KEY) return CTX;
    throw new InvalidApiKeyError(raw.startsWith("pk_live_") ? undefined : "Malformed API key");
  });
});

describe("apiKeyAuth failed-auth throttle", () => {
  it("returns 401 and logs api_key_auth_failed for an unknown key", async () => {
    const res = await call(buildApp(), ATTACKER, BAD_KEY);
    expect(res.status).toBe(401);
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "api_key_auth_failed",
        reason: "invalid",
        ip: ATTACKER,
        path: "/ping",
        failures: 1,
        keyFailures: 1,
      }),
    );
    // The raw key is never logged.
    expect(JSON.stringify(mockLoggerWarn.mock.calls)).not.toContain(BAD_KEY);
  });

  it("classifies missing headers and malformed keys", async () => {
    const app = buildApp(10);
    await call(app, ATTACKER);
    await call(app, ATTACKER, "not-a-key");
    const reasons = mockLoggerWarn.mock.calls.map(([line]) => (line as { reason?: string }).reason);
    expect(reasons).toEqual(["missing_header", "malformed"]);
  });

  it("refuses an IP with 429 + Retry-After after the failure limit, without validating", async () => {
    const app = buildApp(3);
    for (let i = 0; i < 3; i++) expect((await call(app, ATTACKER, BAD_KEY)).status).toBe(401);
    mockValidateApiKey.mockClear();

    const res = await call(app, ATTACKER, BAD_KEY);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(mockValidateApiKey).not.toHaveBeenCalled();
  });

  it("logs and reports the trip once, and logs the first refusal", async () => {
    const app = buildApp(3);
    for (let i = 0; i < 3; i++) await call(app, ATTACKER, BAD_KEY);
    await call(app, ATTACKER, BAD_KEY);
    await call(app, ATTACKER, BAD_KEY);

    const throttled = mockLoggerWarn.mock.calls
      .map(([line]) => line as { event: string; phase?: string })
      .filter((line) => line.event === "api_key_auth_throttled");
    expect(throttled.map((line) => line.phase)).toEqual(["tripped", "rejecting"]);
    expect(throttled[0]).toMatchObject({ scope: "credentials" });
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      "api_key_auth_throttled",
      expect.objectContaining({ fingerprint: ["api-key-auth-throttled"], tags: { area: "auth_throttle" } }),
    );
  });

  it("never affects a valid key from another IP", async () => {
    const app = buildApp(3);
    for (let i = 0; i < 10; i++) await call(app, ATTACKER, BAD_KEY);

    const res = await call(app, CAMP_SITE, GOOD_KEY);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ keyId: "key-1" });
  });

  it("lets a key already validated on this instance through its own throttled IP", async () => {
    const app = buildApp(3);
    // The camp site authenticates, then an attacker on the same shared egress IP floods bad keys.
    expect((await call(app, CAMP_SITE, GOOD_KEY)).status).toBe(200);
    for (let i = 0; i < 5; i++) await call(app, CAMP_SITE, BAD_KEY);
    expect((await call(app, CAMP_SITE, BAD_KEY)).status).toBe(429);

    expect((await call(app, CAMP_SITE, GOOD_KEY)).status).toBe(200);
  });

  it("still validates a valid key on an IP refusing missing and malformed credentials", async () => {
    // Shared egress: another tenant's stale key sends 401s from the camp site's IP. A camp
    // key this instance has never validated (a new instance) must still get through.
    const app = buildApp(3, 50);
    for (let i = 0; i < 10; i++) await call(app, CAMP_SITE, BAD_KEY);
    expect((await call(app, CAMP_SITE)).status).toBe(429);
    expect((await call(app, CAMP_SITE, "garbage")).status).toBe(429);

    const res = await call(app, CAMP_SITE, GOOD_KEY);
    expect(res.status).toBe(200);
  });

  it("buckets IPv6 callers by /64, so rotating addresses in one network does not reset the count", async () => {
    const app = buildApp(3);
    await call(app, "2001:db8:1:2::1", BAD_KEY);
    await call(app, "2001:db8:1:2::2", BAD_KEY);
    await call(app, "2001:db8:1:2:ffff::3", BAD_KEY);
    const res = await call(app, "2001:db8:1:2:aaaa:bbbb:cccc:dddd", BAD_KEY);
    expect(res.status).toBe(429);
  });

  it("does not count a database failure as an auth failure", async () => {
    mockValidateApiKey.mockRejectedValue(new Error("connection refused"));
    const app = buildApp(1);
    expect((await call(app, ATTACKER, BAD_KEY)).status).toBe(500);
    expect((await call(app, ATTACKER, BAD_KEY)).status).toBe(500);
    expect(mockLoggerWarn).not.toHaveBeenCalledWith(expect.objectContaining({ event: "api_key_auth_failed" }));
  });

  it("skips validation when an earlier mount already resolved the key (PLA-1207)", async () => {
    const app = new Hono();
    app.onError(errorHandler);
    const throttle = createApiKeyAuthThrottle();
    app.use("*", apiKeyAuth({ throttle }));
    app.use("*", apiKeyAuth({ throttle }));
    app.get("/ping", (c) => c.json({ ok: true }));
    expect((await call(app, CAMP_SITE, GOOD_KEY)).status).toBe(200);
    expect(mockValidateApiKey).toHaveBeenCalledTimes(1);
  });
});
