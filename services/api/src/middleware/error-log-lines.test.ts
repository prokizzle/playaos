import { describe, expect, it } from "vitest";

import { buildProductionErrorLog, buildRateLimitHitLog, isProductionRuntime } from "./error-log-lines";

describe("isProductionRuntime", () => {
  it("uses VERCEL_ENV production when present", () => {
    expect(isProductionRuntime({ VERCEL_ENV: "production", NODE_ENV: "development" })).toBe(true);
    expect(isProductionRuntime({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe(false);
  });

  it("falls back to NODE_ENV production outside Vercel", () => {
    expect(isProductionRuntime({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionRuntime({ NODE_ENV: "development" })).toBe(false);
  });
});

describe("buildProductionErrorLog", () => {
  it("keeps only request metadata and error identifiers", () => {
    expect(
      buildProductionErrorLog({
        requestId: "req_123",
        method: "POST",
        path: "/api/v1/profiles",
        status: 500,
        errorCode: "UNKNOWN",
        errorClass: "Error",
      }),
    ).toEqual({
      requestId: "req_123",
      method: "POST",
      path: "/api/v1/profiles",
      status: 500,
      errorCode: "UNKNOWN",
      errorClass: "Error",
    });
  });
});

describe("buildRateLimitHitLog", () => {
  it("includes request and API key context", () => {
    expect(
      buildRateLimitHitLog({
        requestId: "req_rl",
        method: "GET",
        path: "/api/v1/members",
        orgId: "org_1",
        keyId: "key_1",
        retryAfterSeconds: 30,
      }),
    ).toMatchObject({
      level: "warn",
      event: "rate_limit_hit",
      requestId: "req_rl",
      orgId: "org_1",
      keyId: "key_1",
      retryAfterSeconds: 30,
    });
  });
});
