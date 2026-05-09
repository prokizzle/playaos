import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: { query: { profiles: { findFirst: vi.fn() } } },
}));
vi.mock("@clerk/backend", () => ({ verifyToken: vi.fn() }));
vi.mock("./camp-key", () => ({ resolveCampKey: vi.fn() }));
vi.mock("./rate-limit", () => ({ checkEmbedRateLimit: vi.fn() }));

const { db } = await import("@/lib/drizzle");
const { verifyToken } = await import("@clerk/backend");
const { resolveCampKey } = await import("./camp-key");
const { checkEmbedRateLimit } = await import("./rate-limit");
const { authenticateEmbedRequest } = await import("./auth");

import type { NextRequest } from "next/server";

import type { EmbedAuthResult } from "./auth";

const mockFindFirst = vi.mocked(db.query.profiles.findFirst);
const mockVerifyToken = vi.mocked(verifyToken);
const mockResolveCampKey = vi.mocked(resolveCampKey);
const mockCheckRateLimit = vi.mocked(checkEmbedRateLimit);

function makeRequest(headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/dues/status", { headers }) as unknown as NextRequest;
}

function errorStatus(result: EmbedAuthResult): number | undefined {
  return result.error ? (result as Extract<EmbedAuthResult, { status: number }>).status : undefined;
}

describe("authenticateEmbedRequest", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockCheckRateLimit.mockReturnValue(true);
    mockResolveCampKey.mockResolvedValue("org-1");
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockVerifyToken.mockResolvedValue({ sub: "clerk-user-1" } as any);
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1" } as any);
  });

  it("returns orgId + profileId on fully valid request", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(result).toEqual({ orgId: "org-1", profileId: "profile-1", error: null });
  });

  it("returns 400 when X-Camp-Key is missing", async () => {
    const req = makeRequest({ authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(result.error).toBeTruthy();
    expect(errorStatus(result)).toBe(400);
    expect(mockResolveCampKey).not.toHaveBeenCalled();
  });

  it("returns 401 when camp key is invalid — rate limit is not checked", async () => {
    mockResolveCampKey.mockResolvedValue(null);
    const req = makeRequest({ "x-camp-key": "pk_live_bad", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
    expect(mockVerifyToken).not.toHaveBeenCalled();
  });

  it("returns 429 when org rate limit exceeded — orgId is passed to rate limiter", async () => {
    mockCheckRateLimit.mockReturnValue(false);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(429);
    expect(mockCheckRateLimit).toHaveBeenCalledWith("org-1");
    expect(mockVerifyToken).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is missing", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(mockVerifyToken).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is not Bearer", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Basic token123" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
  });

  it("returns 401 when Clerk JWT verification fails", async () => {
    mockVerifyToken.mockRejectedValue(new Error("invalid token"));
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer bad_token" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns 401 when JWT has no sub claim", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockVerifyToken.mockResolvedValue({ sub: "" } as any);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
  });

  it("returns 401 when member profile not found in org", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
  });
});
