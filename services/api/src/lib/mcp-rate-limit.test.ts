import { afterEach, describe, expect, it } from "vitest";

import { __resetMcpRateLimit, checkMcpRateLimit } from "./mcp-rate-limit";

function req(ip: string): Request {
  return new Request("https://api.test/mcp", { method: "POST", headers: { "x-forwarded-for": ip } });
}

afterEach(() => __resetMcpRateLimit());

describe("checkMcpRateLimit", () => {
  it("allows up to the limit, then returns 429 with headers", () => {
    for (let i = 0; i < 60; i += 1) {
      expect(checkMcpRateLimit(req("1.1.1.1"))).toBeNull();
    }
    const limited = checkMcpRateLimit(req("1.1.1.1"));
    expect(limited?.status).toBe(429);
    expect(limited?.headers.get("Retry-After")).toBeTruthy();
    expect(limited?.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(limited?.headers.get("X-RateLimit-Remaining")).toBe("0");
  });

  it("tracks IPs independently", () => {
    for (let i = 0; i < 60; i += 1) checkMcpRateLimit(req("2.2.2.2"));
    expect(checkMcpRateLimit(req("2.2.2.2"))?.status).toBe(429);
    expect(checkMcpRateLimit(req("3.3.3.3"))).toBeNull();
  });

  it("keys off the first x-forwarded-for hop", () => {
    const r = new Request("https://api.test/mcp", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } });
    expect(checkMcpRateLimit(r)).toBeNull();
  });
});
