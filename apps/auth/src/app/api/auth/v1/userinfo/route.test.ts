// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();

vi.mock("@playa-os/db", () => ({
  dbAdmin: { query: { profiles: { findFirst: mockFindFirst } } },
  profiles: {
    id: "id",
    email: "email",
    firstName: "firstName",
    lastName: "lastName",
    role: "role",
    orgId: "orgId",
  },
}));

vi.mock("@playa-os/auth", () => ({
  verifyPlayaOSToken: vi.fn(),
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ _and: args }),
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
}));

const { verifyPlayaOSToken } = await import("@playa-os/auth");
const { GET } = await import("./route");

function makeRequest(headers: Record<string, string> = {}): Request {
  return new Request("https://auth.playaos.app/api/auth/v1/userinfo", { method: "GET", headers });
}

beforeEach(() => {
  vi.mocked(verifyPlayaOSToken).mockResolvedValue({
    ok: true,
    claims: {
      sub: "p-1",
      org: "org-1",
      role: "member",
      scope: "embed",
      iss: "https://auth.playaos.app",
      aud: "org-1",
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 100,
    },
  });
  mockFindFirst.mockResolvedValue({
    id: "p-1",
    email: "alice@example.com",
    firstName: "Alice",
    lastName: "Brown",
    role: "member",
    orgId: "org-1",
    status: "active",
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/auth/v1/userinfo", () => {
  it("happy path: valid Bearer + verifier ok → 200 with profile fields", async () => {
    const res = await GET(makeRequest({ authorization: "Bearer xyz" }) as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      id: "p-1",
      email: "alice@example.com",
      name: "Alice Brown",
      role: "member",
      orgId: "org-1",
    });
    expect(verifyPlayaOSToken).toHaveBeenCalledWith("xyz", { _unsafe_skip_audience_check: true });
  });

  it("missing Authorization header → 401 with missing_bearer", async () => {
    const res = await GET(makeRequest() as never);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("missing_bearer");
    expect(verifyPlayaOSToken).not.toHaveBeenCalled();
  });

  it("Authorization header without 'Bearer ' prefix → 401 with missing_bearer", async () => {
    const res = await GET(makeRequest({ authorization: "Basic abc" }) as never);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("missing_bearer");
    expect(verifyPlayaOSToken).not.toHaveBeenCalled();
  });

  it("accepts case-insensitive Bearer scheme", async () => {
    const res = await GET(makeRequest({ authorization: "bearer xyz" }) as never);
    expect(res.status).toBe(200);
    expect(verifyPlayaOSToken).toHaveBeenCalledWith("xyz", { _unsafe_skip_audience_check: true });
  });

  it("verifier returns invalid_signature → 401 with invalid_signature", async () => {
    vi.mocked(verifyPlayaOSToken).mockResolvedValue({ ok: false, reason: "invalid_signature" });
    const res = await GET(makeRequest({ authorization: "Bearer tampered" }) as never);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("invalid_signature");
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("profile lookup miss → 404 with profile_not_found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const res = await GET(makeRequest({ authorization: "Bearer xyz" }) as never);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("profile_not_found");
  });

  it("inactive profile → 401 with profile_inactive", async () => {
    mockFindFirst.mockResolvedValue({
      id: "p-1",
      email: "alice@example.com",
      firstName: "Alice",
      lastName: "Brown",
      role: "member",
      orgId: "org-1",
      status: "inactive",
    });
    const res = await GET(makeRequest({ authorization: "Bearer xyz" }) as never);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("profile_inactive");
  });
});
