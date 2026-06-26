import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { errorHandler } from "./error-handler";
import { publicRateLimit } from "./public-rate-limit";

function buildApp(limit: number) {
  const app = new Hono();
  app.onError(errorHandler);
  app.use("*", publicRateLimit({ limit, windowMs: 60_000 }));
  app.get("/ping", (c) => c.json({ ok: true }));
  return app;
}

const fromIp = (ip: string) => ({ headers: { "x-forwarded-for": ip } });

describe("publicRateLimit", () => {
  it("allows requests under the limit and emits X-RateLimit-* headers", async () => {
    const res = await buildApp(3).request("/ping", fromIp("1.1.1.1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("3");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("2");
  });

  it("returns 429 with Retry-After once the per-IP limit is exceeded", async () => {
    const app = buildApp(2);
    await app.request("/ping", fromIp("2.2.2.2"));
    await app.request("/ping", fromIp("2.2.2.2"));
    const res = await app.request("/ping", fromIp("2.2.2.2"));
    expect(res.status).toBe(429);
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(((await res.json()) as { code: string }).code).toBe("RATE_LIMIT");
  });

  it("isolates limits per IP", async () => {
    const app = buildApp(1);
    expect((await app.request("/ping", fromIp("3.3.3.3"))).status).toBe(200);
    expect((await app.request("/ping", fromIp("4.4.4.4"))).status).toBe(200);
    expect((await app.request("/ping", fromIp("3.3.3.3"))).status).toBe(429);
  });
});
