import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: { query: { profiles: { findFirst: vi.fn() } } },
}));
vi.mock("@clerk/backend", () => ({ verifyToken: vi.fn() }));
vi.mock("./camp-key", () => ({ resolveCampKey: vi.fn() }));
vi.mock("./rate-limit", () => ({
  checkEmbedRateLimit: vi.fn(),
  checkAnonymousEmbedRateLimit: vi.fn(),
}));

const { db } = await import("@/lib/drizzle");
const { verifyToken } = await import("@clerk/backend");
const { resolveCampKey } = await import("./camp-key");
const { checkAnonymousEmbedRateLimit, checkEmbedRateLimit } = await import("./rate-limit");
const { authenticateAnonymousEmbedRequest, authenticateEmbedRequest, extractClientIp } = await import("./auth");

import type { NextRequest } from "next/server";

import type { AnonymousEmbedAuthResult, EmbedAuthResult } from "./auth";

const mockFindFirst = vi.mocked(db.query.profiles.findFirst);
const mockVerifyToken = vi.mocked(verifyToken);
const mockResolveCampKey = vi.mocked(resolveCampKey);
const mockCheckRateLimit = vi.mocked(checkEmbedRateLimit);
const mockCheckAnonRateLimit = vi.mocked(checkAnonymousEmbedRateLimit);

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

function anonErrorStatus(result: AnonymousEmbedAuthResult): number | undefined {
  return result.error ? (result as Extract<AnonymousEmbedAuthResult, { status: number }>).status : undefined;
}

describe("authenticateAnonymousEmbedRequest", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockCheckAnonRateLimit.mockReturnValue(true);
    mockResolveCampKey.mockResolvedValue("org-1");
  });

  it("returns orgId + ip on valid request with x-forwarded-for", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", "x-forwarded-for": "1.2.3.4, 10.0.0.1" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(result).toEqual({ orgId: "org-1", ip: "1.2.3.4", error: null });
    expect(mockCheckAnonRateLimit).toHaveBeenCalledWith("org-1", "1.2.3.4");
  });

  it("returns 400 when X-Camp-Key is missing", async () => {
    const req = makeRequest({ "x-forwarded-for": "1.2.3.4" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(anonErrorStatus(result)).toBe(400);
    expect(mockResolveCampKey).not.toHaveBeenCalled();
  });

  it("returns 401 when camp key is invalid — rate limit is not checked", async () => {
    mockResolveCampKey.mockResolvedValue(null);
    const req = makeRequest({ "x-camp-key": "pk_live_bad", "x-forwarded-for": "1.2.3.4" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(anonErrorStatus(result)).toBe(401);
    expect(mockCheckAnonRateLimit).not.toHaveBeenCalled();
  });

  it("returns 429 when dual rate limit rejects", async () => {
    mockCheckAnonRateLimit.mockReturnValue(false);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", "x-forwarded-for": "1.2.3.4" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(anonErrorStatus(result)).toBe(429);
  });

  it("does NOT require an Authorization header (anonymous endpoint)", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", "x-forwarded-for": "1.2.3.4" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(result.error).toBeNull();
    expect(mockVerifyToken).not.toHaveBeenCalled();
  });

  it("uses x-real-ip when x-forwarded-for is absent", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", "x-real-ip": "9.9.9.9" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(result).toEqual({ orgId: "org-1", ip: "9.9.9.9", error: null });
  });

  it("uses literal 'unknown' when no IP header is present", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc" });
    const result = await authenticateAnonymousEmbedRequest(req);
    expect(result).toEqual({ orgId: "org-1", ip: "unknown", error: null });
  });
});

describe("extractClientIp", () => {
  it("returns the first entry of x-forwarded-for", () => {
    const req = makeRequest({ "x-forwarded-for": "1.2.3.4, 10.0.0.1, 192.168.1.1" });
    expect(extractClientIp(req)).toBe("1.2.3.4");
  });

  it("trims whitespace around the first entry", () => {
    const req = makeRequest({ "x-forwarded-for": "   5.5.5.5  , 10.0.0.1" });
    expect(extractClientIp(req)).toBe("5.5.5.5");
  });

  it("falls back to x-real-ip when x-forwarded-for is missing", () => {
    const req = makeRequest({ "x-real-ip": "7.7.7.7" });
    expect(extractClientIp(req)).toBe("7.7.7.7");
  });

  it("returns 'unknown' when neither header is set", () => {
    const req = makeRequest({});
    expect(extractClientIp(req)).toBe("unknown");
  });

  it("returns 'unknown' when x-forwarded-for is empty after the comma split", () => {
    const req = makeRequest({ "x-forwarded-for": "" });
    expect(extractClientIp(req)).toBe("unknown");
  });
});
