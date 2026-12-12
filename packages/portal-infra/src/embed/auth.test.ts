import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: vi.fn() } } },
}));
vi.mock("@playa-os/auth", () => ({
  verifyPlayaOSToken: vi.fn(),
  verifySupabaseJwt: vi.fn(),
  supabaseClaimsToOrgContext: vi.fn(),
  looksLikeSupabaseJwt: vi.fn(),
  extractBearerToken: (header: string | null | undefined) => {
    const match = header?.match(/^bearer\s+(.+)$/i);
    return match ? match[1].trim() : null;
  },
}));
vi.mock("./camp-key", () => ({ resolveCampKey: vi.fn() }));
vi.mock("./rate-limit", () => ({
  checkEmbedRateLimit: vi.fn(),
  checkAnonymousEmbedRateLimit: vi.fn(),
}));

const { dbAdmin } = await import("@playa-os/db/client");
const { looksLikeSupabaseJwt, supabaseClaimsToOrgContext, verifyPlayaOSToken, verifySupabaseJwt } = await import(
  "@playa-os/auth"
);
const { resolveCampKey } = await import("./camp-key");
const { checkAnonymousEmbedRateLimit, checkEmbedRateLimit } = await import("./rate-limit");
const {
  authenticateAnonymousEmbedRequest,
  authenticateEmbedAdminRequest,
  authenticateEmbedRequest,
  authenticateEmbedSubmissionRequest,
  extractClientIp,
} = await import("./auth");

import type { NextRequest } from "next/server";

import type { AnonymousEmbedAuthResult, EmbedAuthResult, EmbedSubmissionAuthResult } from "./auth";

const mockFindFirst = vi.mocked(dbAdmin.query.profiles.findFirst);
const mockVerifyPlayaOSToken = vi.mocked(verifyPlayaOSToken);
const mockVerifySupabaseJwt = vi.mocked(verifySupabaseJwt);
const mockLooksLikeSupabaseJwt = vi.mocked(looksLikeSupabaseJwt);
const mockSupabaseClaimsToOrgContext = vi.mocked(supabaseClaimsToOrgContext);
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
    mockLooksLikeSupabaseJwt.mockReturnValue(true);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      claims: {} as any,
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        orgId: "org-1",
        profileId: "profile-1",
        supabaseUserId: "supabase-user-1",
        role: "member",
        email: "member@example.com",
        clientId: null,
      },
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", status: "active" } as any);
  });

  it("returns orgId + profileId on fully valid request", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(result).toEqual({ orgId: "org-1", profileId: "profile-1", profileStatus: "active", error: null });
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
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns 429 when org rate limit exceeded — orgId is passed to rate limiter", async () => {
    mockCheckRateLimit.mockReturnValue(false);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(429);
    expect(mockCheckRateLimit).toHaveBeenCalledWith("org-1");
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is missing", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns 401 when Authorization header is not Bearer", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Basic token123" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
  });

  it("rejects non-Supabase bearer tokens before verification", async () => {
    mockLooksLikeSupabaseJwt.mockReturnValue(false);

    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token123" });
    const result = await authenticateEmbedRequest(req);

    expect(errorStatus(result)).toBe(401);
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("returns 401 when Supabase JWT verification fails", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "invalid_signature" });
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer bad_token" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns 401 when JWT has no org context", async () => {
    mockSupabaseClaimsToOrgContext.mockReturnValue({ ok: false, reason: "missing_org_claims" });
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

  it("returns 401 when member profile is inactive", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", status: "inactive" } as any);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token" });
    const result = await authenticateEmbedRequest(req);
    expect(errorStatus(result)).toBe(401);
    expect(result.error).toMatch(/no longer active/i);
  });

  // Pins the member self-update policy (playa-0i3qp.11.73): like the portal profile page, a member
  // not yet approved may still edit their own profile; only inactive and rejected are refused.
  it.each(["pending", "registered", null])("admits a %s profile", async (status) => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", status } as any);
    const req = makeRequest({ "x-camp-key": "pk_live_abc", authorization: "Bearer token" });
    const result = await authenticateEmbedRequest(req);
    expect(result.error).toBeNull();
    expect(result.profileId).toBe("profile-1");
  });

  it("returns 401 when member profile is rejected", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", status: "rejected" } as any);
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
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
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

function submissionErrorStatus(result: EmbedSubmissionAuthResult): number | undefined {
  return result.error ? (result as Extract<EmbedSubmissionAuthResult, { status: number }>).status : undefined;
}

describe("authenticateEmbedSubmissionRequest (PLA-573 T25)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockResolveCampKey.mockResolvedValue("org-1");
    mockCheckAnonRateLimit.mockReturnValue(true);
  });

  it("no Bearer header → falls through to anonymous; returns profileId=null with org/ip", async () => {
    const req = makeRequest({ "x-camp-key": "pk_live_abc", "x-forwarded-for": "1.2.3.4" });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(result).toEqual({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
    expect(mockVerifyPlayaOSToken).not.toHaveBeenCalled();
  });

  it("Bearer + valid JWT + matching aud → returns profileId from claims.sub", async () => {
    mockVerifyPlayaOSToken.mockResolvedValue({
      ok: true,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      claims: { sub: "profile-7", aud: "org-1" } as any,
    });
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-7" } as any);
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer good-jwt",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(result).toEqual({ orgId: "org-1", profileId: "profile-7", ip: "1.2.3.4", error: null });
    expect(mockVerifyPlayaOSToken).toHaveBeenCalledWith("good-jwt", { expectedAud: "org-1" });
  });

  it("Bearer + valid JWT but profile not in org → 401 'Profile not in org'", async () => {
    mockVerifyPlayaOSToken.mockResolvedValue({
      ok: true,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      claims: { sub: "profile-deleted", aud: "org-1" } as any,
    });
    mockFindFirst.mockResolvedValue(undefined);
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer good-jwt",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(401);
    expect(result.error).toBe("Profile not in org");
    expect(result).toMatchObject({ code: "profile_not_in_org" });
  });

  it("Bearer + unknown camp key → 401 invalid_camp_key, not invalid_token (playa-0i3qp.11.76)", async () => {
    mockResolveCampKey.mockResolvedValue(null);
    const req = makeRequest({ "x-camp-key": "pk_live_gone", authorization: "Bearer good-jwt" });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(result).toMatchObject({ error: "Invalid camp key", status: 401, code: "invalid_camp_key" });
    expect(mockVerifyPlayaOSToken).not.toHaveBeenCalled();
  });

  it.each([
    [{ "x-forwarded-for": "1.2.3.4" }, 400, "missing_camp_key"],
    [{ "x-camp-key": "pk_live_gone" }, 401, "invalid_camp_key"],
  ] as const)("anonymous failure %# carries its typed code", async (headers, status, code) => {
    mockResolveCampKey.mockResolvedValue(null);
    const result = await authenticateEmbedSubmissionRequest(makeRequest({ ...headers }));
    expect(result).toMatchObject({ status, code });
  });

  it("Bearer present but JWT invalid → 401 (does NOT fall back to anonymous)", async () => {
    mockVerifyPlayaOSToken.mockResolvedValue({ ok: false, reason: "invalid_signature" });
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer tampered",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(401);
    expect(result).toMatchObject({ code: "invalid_token" });
  });

  it("Bearer present but no X-Camp-Key → 400", async () => {
    const req = makeRequest({ authorization: "Bearer something" });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(400);
    expect(mockVerifyPlayaOSToken).not.toHaveBeenCalled();
  });

  it("Bearer + JWT aud mismatches camp-key orgId → 401 (verifier returns wrong_aud)", async () => {
    mockVerifyPlayaOSToken.mockResolvedValue({ ok: false, reason: "wrong_aud" });
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer cross-org-jwt",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(401);
  });

  it("Bearer path with valid JWT but rate-limit exceeded → 429 (verifier IS called first)", async () => {
    // Rate-limit is enforced AFTER JWT verification so a forged/expired token
    // can't consume bucket capacity. A valid token whose owner is over the
    // bucket still gets 429.
    mockVerifyPlayaOSToken.mockResolvedValue({
      ok: true,
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      claims: { sub: "profile-7", aud: "org-1" } as any,
    });
    mockCheckAnonRateLimit.mockReturnValue(false);
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer doesnt-matter",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(429);
    expect(result).toMatchObject({ code: "rate_limited" });
    expect(mockVerifyPlayaOSToken).toHaveBeenCalledWith("doesnt-matter", { expectedAud: "org-1" });
  });

  it("Bearer path with invalid JWT does NOT consume rate-limit capacity", async () => {
    // Defense: a flood of forged tokens shouldn't be able to lock out a legitimate
    // authenticated client by burning their per-(org, IP) bucket.
    mockVerifyPlayaOSToken.mockResolvedValue({ ok: false, reason: "invalid_signature" });
    const req = makeRequest({
      "x-camp-key": "pk_live_abc",
      authorization: "Bearer tampered",
      "x-forwarded-for": "1.2.3.4",
    });
    const result = await authenticateEmbedSubmissionRequest(req);
    expect(submissionErrorStatus(result)).toBe(401);
    expect(mockCheckAnonRateLimit).not.toHaveBeenCalled();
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

describe("authenticateEmbedAdminRequest (API-03)", () => {
  function primeClaims(role: string) {
    mockLooksLikeSupabaseJwt.mockReturnValue(true);
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: {} as any });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        orgId: "org-1",
        profileId: "profile-1",
        supabaseUserId: "su-1",
        role: role as "admin",
        email: "a@example.com",
        clientId: null,
      },
    });
  }
  const req = () => makeRequest({ authorization: "Bearer tok" });

  beforeEach(() => {
    vi.resetAllMocks();
    primeClaims("admin");
  });

  it("authorizes on the DB role, not the stale JWT claim (demoted admin is refused)", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", name: "A", status: "active", role: "member" } as any);
    const res = await authenticateEmbedAdminRequest(req());
    expect(res.error).toBe("Admin access required");
    expect((res as { status: number }).status).toBe(403);
  });

  it("returns the DB role, even when the claim says super_admin", async () => {
    primeClaims("super_admin");
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", name: "A", status: "active", role: "admin" } as any);
    const res = await authenticateEmbedAdminRequest(req());
    expect(res.error).toBeNull();
    expect(res.role).toBe("admin");
  });

  it.each(["pending", "waitlisted", "invite_sent", "registered"])(
    "refuses an admin profile in status %s",
    async (status) => {
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      mockFindFirst.mockResolvedValue({ id: "profile-1", name: "A", status, role: "admin" } as any);
      const res = await authenticateEmbedAdminRequest(req());
      expect(res.error).not.toBeNull();
      expect((res as { status: number }).status).toBe(401);
    },
  );

  it("accepts an active admin", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ id: "profile-1", name: "A", status: "active", role: "admin" } as any);
    const res = await authenticateEmbedAdminRequest(req());
    expect(res.error).toBeNull();
  });
});
