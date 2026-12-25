import { afterEach, describe, expect, it, vi } from "vitest";

import { hasValidAdminToken } from "./admin-token";

const TOKEN = "s3cret-admin-token";

function request(authorization?: string): Request {
  return new Request("https://auth.test/api/admin/x", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("hasValidAdminToken", () => {
  it("accepts the exact bearer token", () => {
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", TOKEN);
    expect(hasValidAdminToken(request(`Bearer ${TOKEN}`))).toBe(true);
  });

  it("rejects a missing header, a wrong token and a wrong length", () => {
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", TOKEN);
    expect(hasValidAdminToken(request())).toBe(false);
    expect(hasValidAdminToken(request(`Bearer ${TOKEN.slice(0, -1)}x`))).toBe(false);
    expect(hasValidAdminToken(request("Bearer x"))).toBe(false);
    expect(hasValidAdminToken(request(`Bearer ${TOKEN}${TOKEN}`))).toBe(false);
  });

  it("returns false, never throws, for an equal-length header with multibyte characters", () => {
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", TOKEN);
    const sameStringLength = `Bearer ${"é".repeat(TOKEN.length)}`;
    expect(sameStringLength.length).toBe(`Bearer ${TOKEN}`.length);
    expect(() => hasValidAdminToken(request(sameStringLength))).not.toThrow();
    expect(hasValidAdminToken(request(sameStringLength))).toBe(false);
  });

  it("rejects everything when the token is not configured", () => {
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "");
    expect(hasValidAdminToken(request("Bearer "))).toBe(false);
  });
});
