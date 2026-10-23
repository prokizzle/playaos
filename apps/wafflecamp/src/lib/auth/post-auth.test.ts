import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockCookieGet,
  mockCookieDelete,
  mockIsAllowedExternal,
  mockIsAllowedInternal,
  mockIdentifyFromDb,
  mockResolveAuthDestination,
  mockLogError,
  mockLogWarning,
  mockGetProxyMemberProfile,
  backend,
} = vi.hoisted(() => ({
  mockGetProxyMemberProfile: vi.fn(),
  backend: { value: "legacy" },
  mockCookieGet: vi.fn().mockReturnValue(undefined),
  mockCookieDelete: vi.fn(),
  mockIsAllowedExternal: vi.fn().mockReturnValue(false),
  mockIsAllowedInternal: vi.fn().mockReturnValue(false),
  mockIdentifyFromDb: vi.fn(),
  mockResolveAuthDestination: vi.fn().mockResolvedValue("/member/dashboard"),
  mockLogError: vi.fn(),
  mockLogWarning: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: (...args: unknown[]) => mockCookieGet(...args),
    delete: (...args: unknown[]) => mockCookieDelete(...args),
  }),
}));

vi.mock("@/lib/analytics", () => ({
  identifyFromDb: (...args: unknown[]) => mockIdentifyFromDb(...args),
}));

vi.mock("@/lib/auth/resolve-destination", () => ({
  resolveAuthDestination: (...args: unknown[]) => mockResolveAuthDestination(...args),
}));

vi.mock("@/lib/contracts/login-redirect", () => ({
  AUTH_REDIRECT_COOKIE_NAME: "redirect_after_auth",
  isAllowedExternalRedirectUrl: (...args: unknown[]) => mockIsAllowedExternal(...args),
  isAllowedInternalRelativePath: (...args: unknown[]) => mockIsAllowedInternal(...args),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: vi.fn(),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));
vi.mock("@/lib/playaos/proxy-member", () => ({
  getProxyMemberProfile: (...args: unknown[]) => mockGetProxyMemberProfile(...args),
}));

import { resolvePostAuthRedirect } from "./post-auth";

function buildSupabase(profileData: { role: string; status: string } | null, profileError = null) {
  const single = vi.fn().mockResolvedValue({ data: profileData, error: profileError });
  const eq = vi.fn(() => ({ single }));
  const select = vi.fn(() => ({ eq }));
  return { from: vi.fn(() => ({ select })) } as unknown as Parameters<typeof resolvePostAuthRedirect>[0];
}

describe("resolvePostAuthRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.value = "legacy";
    mockCookieGet.mockReturnValue(undefined);
    mockIsAllowedExternal.mockReturnValue(false);
    mockIsAllowedInternal.mockReturnValue(false);
    mockResolveAuthDestination.mockResolvedValue("/member/dashboard");
    mockIdentifyFromDb.mockReturnValue(undefined);
  });

  it("returns redirect URL from cookie when it is an allowed external URL", async () => {
    const targetUrl = "https://camp-list.example.com/foo";
    mockCookieGet.mockReturnValue({ value: encodeURIComponent(targetUrl) });
    mockIsAllowedExternal.mockReturnValue(true);

    const result = await resolvePostAuthRedirect(buildSupabase(null), "user-1");

    expect(result).toBe(targetUrl);
    expect(mockCookieDelete).toHaveBeenCalledWith("redirect_after_auth");
  });

  it("returns redirect URL from cookie when it is an allowed internal path", async () => {
    const targetUrl = "/member/onboarding";
    mockCookieGet.mockReturnValue({ value: encodeURIComponent(targetUrl) });
    mockIsAllowedInternal.mockReturnValue(true);

    const result = await resolvePostAuthRedirect(buildSupabase(null), "user-1");

    expect(result).toBe(targetUrl);
  });

  it("falls through to profile redirect when cookie URL is not allowed", async () => {
    mockCookieGet.mockReturnValue({ value: encodeURIComponent("https://evil.example.com") });
    mockIsAllowedExternal.mockReturnValue(false);
    mockIsAllowedInternal.mockReturnValue(false);
    const supabase = buildSupabase({ role: "member", status: "active" });

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(result).toBe("/member/dashboard");
    // The DB-loaded profile + userId must be forwarded to the resolver, not dropped.
    expect(mockResolveAuthDestination).toHaveBeenCalledWith(
      supabase,
      expect.objectContaining({
        userId: "user-1",
        profile: expect.objectContaining({ role: "member", status: "active" }),
      }),
    );
  });

  it("logs a warning and falls through when cookie URL processing throws", async () => {
    mockCookieGet.mockReturnValue({ value: encodeURIComponent("/some/path") });
    mockIsAllowedExternal.mockImplementation(() => {
      throw new Error("url parse error");
    });
    const supabase = buildSupabase({ role: "member", status: "active" });

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(mockLogWarning).toHaveBeenCalled();
    expect(result).toBe("/member/dashboard");
  });

  it("uses String(err) when a non-Error is thrown in cookie processing (line 40 false branch)", async () => {
    mockCookieGet.mockReturnValue({ value: encodeURIComponent("/some/path") });
    mockIsAllowedExternal.mockImplementation(() => {
      // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for coverage
      throw "non-error string" as any;
    });
    const supabase = buildSupabase({ role: "member", status: "active" });

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(mockLogWarning).toHaveBeenCalled();
    expect(result).toBe("/member/dashboard");
  });

  it("returns profile-based redirect when no cookie is present", async () => {
    const supabase = buildSupabase({ role: "admin", status: "active" });
    mockResolveAuthDestination.mockResolvedValue("/admin/dashboard");

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(result).toBe("/admin/dashboard");
    expect(mockIdentifyFromDb).toHaveBeenCalledWith("user-1");
  });

  it("returns the not-registered path when the resolver diverts an unregistered account", async () => {
    const supabase = buildSupabase({ role: "applicant", status: "registered" });
    mockResolveAuthDestination.mockResolvedValue("/auth/not-registered");

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(result).toBe("/auth/not-registered");
  });

  it("logs error and continues when identifyFromDb throws", async () => {
    const supabase = buildSupabase({ role: "member", status: "active" });
    mockIdentifyFromDb.mockImplementation(() => {
      throw new Error("analytics down");
    });

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(result).toBe("/member/dashboard");
    expect(mockLogError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "analytics down" }),
      expect.objectContaining({ action: "postAuth.identify" }),
    );
  });

  it("logs error when profile lookup fails and returns fallback redirect", async () => {
    const supabase = buildSupabase(null, { message: "not found" } as unknown as null);

    const result = await resolvePostAuthRedirect(supabase, "user-1");

    expect(mockLogError).toHaveBeenCalled();
    expect(result).toBe("/member/dashboard");
  });
});

describe("resolvePostAuthRedirect under PLAYAOS_BACKEND=playaos", () => {
  function playaosSupabase() {
    const from = vi.fn();
    const getSession = vi.fn().mockResolvedValue({ data: { session: { access_token: "session-jwt" } } });
    return { client: { from, auth: { getSession } } as unknown as Parameters<typeof resolvePostAuthRedirect>[0], from };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    backend.value = "playaos";
    mockCookieGet.mockReturnValue(undefined);
  });

  it("sends legacy sign-in flows through PlayaOS sign-in, without touching the legacy session", async () => {
    const { client, from } = playaosSupabase();
    mockCookieGet.mockReturnValue({ value: encodeURIComponent("/member/dashboard") });

    const result = await resolvePostAuthRedirect(client, "user-1");

    expect(result).toBe("/auth/playaos/start");
    expect(from).not.toHaveBeenCalled();
    expect(mockGetProxyMemberProfile).not.toHaveBeenCalled();
    expect(mockResolveAuthDestination).not.toHaveBeenCalled();
  });
});
