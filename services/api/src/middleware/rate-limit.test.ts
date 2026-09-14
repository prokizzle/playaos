import type { ApiKeyContext } from "@playa-os/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCheckRateLimit } = vi.hoisted(() => ({ mockCheckRateLimit: vi.fn() }));

vi.mock("@playa-os/db", () => ({ checkRateLimit: mockCheckRateLimit }));

import { errorHandler } from "./error-handler";
import { rateLimitByPlan } from "./rate-limit";

const ORG_ID = "00000000-0000-0000-0000-000000000001";

function buildApp(plan: ApiKeyContext["plan"]) {
  const app = new Hono<{ Variables: { apiKey: ApiKeyContext } }>();
  app.onError(errorHandler);
  // Stand in for apiKeyAuth: pre-populate the apiKey context so rateLimitByPlan
  // sees an authenticated request.
  app.use("*", async (c, next) => {
    const ctx: ApiKeyContext = { orgId: ORG_ID, scopes: [], keyId: "key-1", plan };
    c.set("apiKey", ctx);
    await next();
  });
  app.use("*", rateLimitByPlan());
  app.get("/ping", (c) => c.json({ ok: true }));
  return app;
}

beforeEach(() => {
  mockCheckRateLimit.mockReset();
});

describe("rateLimitByPlan", () => {
  it("passes through when allowed and adds X-RateLimit-* headers for finite tiers", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 60, remaining: 48 });
    const res = await buildApp("free").request("/ping");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("48");
  });

  it("returns 429 with Retry-After + X-RateLimit-* headers preserved through onError", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: false, retryAfter: 23, limit: 60 });
    const res = await buildApp("free").request("/ping");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("23");
    // Greptile flagged that headers set on Context before throw might not
    // survive Hono's onError path. Lock that they do — clients reading 429
    // need limit/remaining to self-throttle without trial-and-error.
    expect(res.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    const body = (await res.json()) as { error: string; code: string; details?: { retryAfter: number } };
    expect(body.code).toBe("RATE_LIMIT");
    expect(body.details?.retryAfter).toBe(23);
  });

  it("network tier passes through without rate-limit headers (unlimited)", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: null });
    const res = await buildApp("network").request("/ping");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBeNull();
    expect(res.headers.get("X-RateLimit-Remaining")).toBeNull();
  });

  it("uses orgId and plan from the apiKey context", async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ allowed: true, limit: 600, remaining: 599 });
    await buildApp("camp").request("/ping");
    expect(mockCheckRateLimit).toHaveBeenCalledWith(ORG_ID, "camp");
  });

  it("counts at most once when rateLimitByPlan is stacked (PLA-1207)", async () => {
    mockCheckRateLimit.mockResolvedValue({ allowed: true, limit: 60, remaining: 59 });
    const app = new Hono<{ Variables: { apiKey: ApiKeyContext; rateLimitApplied?: boolean } }>();
    app.onError(errorHandler);
    app.use("*", async (c, next) => {
      c.set("apiKey", { orgId: ORG_ID, scopes: [], keyId: "key-1", plan: "free" });
      await next();
    });
    app.use("*", rateLimitByPlan());
    app.use("*", rateLimitByPlan());
    app.use("*", rateLimitByPlan());
    app.get("/ping", (c) => c.json({ ok: true }));

    const res = await app.request("/ping");
    expect(res.status).toBe(200);
    expect(mockCheckRateLimit).toHaveBeenCalledTimes(1);
  });
});
