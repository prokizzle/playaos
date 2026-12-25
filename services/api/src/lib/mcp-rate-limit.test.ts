import { afterEach, describe, expect, it } from "vitest";

import {
  __resetMcpRateLimit,
  checkMcpAccountRateLimit,
  checkMcpRateLimit,
  MCP_ACCOUNT_LIMIT,
  MCP_ANONYMOUS_IP_LIMIT,
  MCP_CREDENTIALED_IP_LIMIT,
} from "./mcp-rate-limit";

function req(ip: string, authorization?: string): Request {
  const headers: Record<string, string> = { "x-real-ip": ip };
  if (authorization) headers.Authorization = authorization;
  return new Request("https://api.test/mcp", { method: "POST", headers });
}

afterEach(() => __resetMcpRateLimit());

describe("checkMcpRateLimit", () => {
  it("allows anonymous requests up to 60/min per IP, then returns 429 with headers", () => {
    expect(MCP_ANONYMOUS_IP_LIMIT).toBe(60);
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

  it("gives credentialed requests their own, looser per-IP ceiling (shared provider egress)", () => {
    for (let i = 0; i < 60; i += 1) checkMcpRateLimit(req("4.4.4.4"));
    expect(checkMcpRateLimit(req("4.4.4.4"))?.status).toBe(429);
    for (let i = 0; i < MCP_CREDENTIALED_IP_LIMIT; i += 1) {
      expect(checkMcpRateLimit(req("4.4.4.4", "Bearer eyJ.a.b"))).toBeNull();
    }
    expect(checkMcpRateLimit(req("4.4.4.4", "Bearer eyJ.a.b"))?.headers.get("X-RateLimit-Limit")).toBe(
      String(MCP_CREDENTIALED_IP_LIMIT),
    );
  });

  it("buckets IPv6 callers by /64", () => {
    for (let i = 0; i < 60; i += 1) checkMcpRateLimit(req(`2001:db8:5:6::${(i + 1).toString(16)}`));
    expect(checkMcpRateLimit(req("2001:db8:5:6:ffff::1"))?.status).toBe(429);
  });

  it("keys off the first x-forwarded-for hop when x-real-ip is absent", () => {
    const r = new Request("https://api.test/mcp", { headers: { "x-forwarded-for": "9.9.9.9, 10.0.0.1" } });
    expect(checkMcpRateLimit(r)).toBeNull();
  });
});

describe("checkMcpAccountRateLimit", () => {
  it("limits each account on its own", () => {
    for (let i = 0; i < MCP_ACCOUNT_LIMIT; i += 1) expect(checkMcpAccountRateLimit("user-1")).toBeNull();
    expect(checkMcpAccountRateLimit("user-1")?.status).toBe(429);
    expect(checkMcpAccountRateLimit("user-2")).toBeNull();
  });
});
