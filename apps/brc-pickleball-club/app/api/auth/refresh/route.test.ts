import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const { raw, set, clear, refresh, verify } = vi.hoisted(() => ({
  raw: vi.fn(),
  set: vi.fn(),
  clear: vi.fn(),
  refresh: vi.fn(),
  verify: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({
  getRawSession: raw,
  setSessionCookie: set,
  clearSessionCookie: clear,
  refreshSession: refresh,
}));
vi.mock("@/lib/playaos/verify", async (original) => ({
  ...(await original<typeof import("@/lib/playaos/verify")>()),
  resolveMemberClaims: verify,
  isBrcMember: (claims: { role: string }) => claims.role === "member",
}));
import { GET } from "./route";
beforeEach(() => {
  vi.clearAllMocks();
  raw.mockResolvedValue({ accessToken: "old", refreshToken: "refresh", expiresAt: "2020-01-01T00:00:00Z" });
  refresh.mockResolvedValue({
    accessToken: "fresh-access",
    refreshToken: "rotated",
    expiresAt: "2030-01-01T00:00:00Z",
  });
  verify.mockResolvedValue({ role: "member" });
});
it("validates the rotated access token before writing cookies", async () => {
  const response = await GET(new NextRequest("https://brc.example.test/api/auth/refresh?next=/member/profile"));
  expect(verify).toHaveBeenCalledWith("fresh-access");
  expect(set).toHaveBeenCalledWith(expect.objectContaining({ accessToken: "fresh-access", refreshToken: "rotated" }));
  expect(response.headers.get("location")).toBe("https://brc.example.test/member/profile");
});
it("clears a rejected refreshed identity", async () => {
  verify.mockRejectedValue(new Error("revoked"));
  const response = await GET(new NextRequest("https://brc.example.test/api/auth/refresh"));
  expect(clear).toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
});

it("preserves newly rotated cookies when membership lookup is temporarily unavailable", async () => {
  const { IdentityUnavailableError } = await import("@/lib/playaos/verify");
  verify.mockRejectedValue(new IdentityUnavailableError(new Error("upstream")));
  const response = await GET(new NextRequest("https://brc.example.test/api/auth/refresh"));
  expect(response.status).toBe(503);
  expect(response.headers.get("retry-after")).toBe("5");
  expect(clear).not.toHaveBeenCalled();
  expect(set).toHaveBeenCalledWith(expect.objectContaining({ refreshToken: "rotated" }));
});
it("leaves existing cookies intact when the token service is temporarily unavailable", async () => {
  const { IdentityUnavailableError } = await import("@/lib/playaos/verify");
  refresh.mockRejectedValue(new IdentityUnavailableError(new TypeError("fetch failed")));
  const response = await GET(new NextRequest("https://brc.example.test/api/auth/refresh"));
  expect(response.status).toBe(503);
  expect(clear).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
});
