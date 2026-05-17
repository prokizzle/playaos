import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  _clearAuthApiRateLimitStoresForTests,
  AUTH_API_RATE_LIMIT_MAX_PER_CLIENT,
  AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP,
  AUTH_API_RATE_LIMIT_WINDOW_MS_PER_CLIENT_IP,
  checkAuthApiRateLimit,
} from "./rate-limit";

function expectAllowedCalls(client: string, ip: string, count: number): void {
  for (let i = 0; i < count; i++) {
    expect(checkAuthApiRateLimit(client, ip)).toBe(true);
  }
}

describe("checkAuthApiRateLimit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    _clearAuthApiRateLimitStoresForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    _clearAuthApiRateLimitStoresForTests();
  });

  it("allows the first request and increments both counters", () => {
    expect(checkAuthApiRateLimit("client-a", "1.1.1.1")).toBe(true);

    // Per-(client, ip) limit is the lower of the two (20), so we should be
    // able to call 19 more times from this IP before the IP bucket caps out.
    expectAllowedCalls("client-a", "1.1.1.1", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP - 1);
    expect(checkAuthApiRateLimit("client-a", "1.1.1.1")).toBe(false);
  });

  it("rejects when per-client bucket is exhausted; per-(client, ip) counter NOT incremented for rejected call", () => {
    // Hammer per-client to its limit (60) using many distinct IPs so the
    // per-IP bucket never blocks first.
    for (let i = 0; i < AUTH_API_RATE_LIMIT_MAX_PER_CLIENT; i++) {
      const ip = `10.0.${Math.floor(i / 256)}.${i % 256}`;
      expect(checkAuthApiRateLimit("client-saturated", ip)).toBe(true);
    }
    // 61st request from a fresh IP should be rejected by the per-client bucket.
    expect(checkAuthApiRateLimit("client-saturated", "11.0.0.1")).toBe(false);

    // The per-IP bucket for that fresh IP must NOT have been incremented —
    // so once we advance past the per-client window, that IP should be able to
    // burst up to MAX_PER_CLIENT_IP requests, not MAX_PER_CLIENT_IP - 1.
    vi.advanceTimersByTime(AUTH_API_RATE_LIMIT_WINDOW_MS_PER_CLIENT_IP + 1);
    expectAllowedCalls("client-saturated", "11.0.0.1", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
  });

  it("rejects when per-(client, ip) bucket is exhausted; per-client counter NOT incremented for rejected call", () => {
    // Burn the per-IP bucket via 20 requests from one IP.
    expectAllowedCalls("client-x", "9.9.9.9", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
    expect(checkAuthApiRateLimit("client-x", "9.9.9.9")).toBe(false);

    // If the rejected call had double-counted per-client, we'd see fewer
    // than (MAX_PER_CLIENT - MAX_PER_CLIENT_IP) = 40 fresh-IP requests succeed.
    for (let i = 0; i < AUTH_API_RATE_LIMIT_MAX_PER_CLIENT - AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP; i++) {
      const ip = `20.0.${Math.floor(i / 256)}.${i % 256}`;
      expect(checkAuthApiRateLimit("client-x", ip)).toBe(true);
    }
    // 61st total → per-client cap.
    expect(checkAuthApiRateLimit("client-x", "21.0.0.1")).toBe(false);
  });

  it("isolates per-(client, ip) buckets across IPs against the same client", () => {
    expectAllowedCalls("client-shared", "1.2.3.4", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
    expect(checkAuthApiRateLimit("client-shared", "1.2.3.4")).toBe(false);
    expect(checkAuthApiRateLimit("client-shared", "5.6.7.8")).toBe(true);
  });

  it("isolates per-client buckets across clients on the same IP", () => {
    expectAllowedCalls("client-a", "100.100.100.100", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
    // Same IP, same client → rejected.
    expect(checkAuthApiRateLimit("client-a", "100.100.100.100")).toBe(false);
    // Different client from the same IP → allowed.
    expect(checkAuthApiRateLimit("client-b", "100.100.100.100")).toBe(true);
  });

  it("resets the counter after the window elapses", () => {
    expectAllowedCalls("client-reset", "8.8.8.8", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
    expect(checkAuthApiRateLimit("client-reset", "8.8.8.8")).toBe(false);

    vi.advanceTimersByTime(AUTH_API_RATE_LIMIT_WINDOW_MS_PER_CLIENT_IP + 1);
    expect(checkAuthApiRateLimit("client-reset", "8.8.8.8")).toBe(true);
  });

  it("_clearAuthApiRateLimitStoresForTests clears both stores", () => {
    expectAllowedCalls("client-clear", "7.7.7.7", AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP);
    expect(checkAuthApiRateLimit("client-clear", "7.7.7.7")).toBe(false);

    _clearAuthApiRateLimitStoresForTests();
    expect(checkAuthApiRateLimit("client-clear", "7.7.7.7")).toBe(true);
  });

  it("AUTH_API_RATE_LIMIT_MAX_PER_CLIENT is 60", () => {
    expect(AUTH_API_RATE_LIMIT_MAX_PER_CLIENT).toBe(60);
  });

  it("AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP is 20", () => {
    expect(AUTH_API_RATE_LIMIT_MAX_PER_CLIENT_IP).toBe(20);
  });
});
