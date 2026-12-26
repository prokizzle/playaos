import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock Supabase client
const mockExchangeCodeForSession = vi.fn();
const mockVerifyOtp = vi.fn();
const mockGetUser = vi.fn();
const mockSelectSingle = vi.fn();
// resolveAuthDestination's application existence check: .from("applications")...maybeSingle().
// Defaults to "no application" so applicant/no-profile sign-ins resolve to the not-registered page.
const mockApplicationMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
const mockGetSession = vi.fn().mockResolvedValue({ data: { session: { access_token: "session-jwt" } } });
const mockFrom = vi.fn();

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
const { mockGetProxyMemberProfile } = vi.hoisted(() => ({ mockGetProxyMemberProfile: vi.fn() }));
vi.mock("@/lib/playaos/proxy-member", () => ({
  getProxyMemberProfile: (...args: unknown[]) => mockGetProxyMemberProfile(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        exchangeCodeForSession: mockExchangeCodeForSession,
        verifyOtp: mockVerifyOtp,
        getUser: mockGetUser,
        getSession: mockGetSession,
      },
      from: vi.fn((table: string) => {
        mockFrom(table);
        if (table === "applications") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(() => ({ maybeSingle: mockApplicationMaybeSingle })),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockSelectSingle,
            })),
          })),
        };
      }),
    }),
  ),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { GET } from "./route";

describe("Auth Callback Route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset the application-existence check to its default (no application on file) so a
    // mockResolvedValue set by one test never leaks into the next.
    mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  describe("PKCE flow (magic link with token_hash)", () => {
    it("redirects to reset-password when type=recovery and OTP succeeds", async () => {
      mockVerifyOtp.mockResolvedValue({ error: null });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=recovery");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/auth/reset-password");
    });

    it("logs a PKCE missing-verifier OTP error as Axiom-only warning (no Sentry)", async () => {
      // Cross-device / cleared-storage PKCE is expected user behaviour — warn, don't Sentry.
      mockVerifyOtp.mockResolvedValue({ error: { name: "AuthPKCECodeVerifierMissingError" } });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=magiclink");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_restart");
      expect(logWarning).toHaveBeenCalledWith(
        "Auth flow error",
        expect.objectContaining({
          action: "authCallback.verifyOtp",
          extra: expect.objectContaining({ expectedReason: "missing_verifier" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("verifies OTP and redirects admin to dashboard", async () => {
      mockVerifyOtp.mockResolvedValue({ error: null });
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "user-123", role: "admin", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=magiclink");

      const response = await GET(request);

      expect(mockVerifyOtp).toHaveBeenCalledWith({
        token_hash: "abc123",
        type: "magiclink",
      });
      expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    });

    it("redirects to login when OTP verification fails", async () => {
      mockVerifyOtp.mockResolvedValue({ error: { message: "Invalid token" } });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=invalid&type=magiclink");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    });

    it("redirects to login when user not found after verification", async () => {
      mockVerifyOtp.mockResolvedValue({ error: null });
      mockGetUser.mockResolvedValue({ data: { user: null } });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=magiclink");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    });
  });

  describe("external redirect cookie", () => {
    it("ignores cookie when header has no auth_redirect match", async () => {
      const request = new Request("http://localhost:3000/auth/callback", {
        headers: { Cookie: "other=value; session=abc" },
      });

      const response = await GET(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });

    it("ignores auth_redirect cookie when value has invalid encoding", async () => {
      const request = new Request("http://localhost:3000/auth/callback", {
        headers: { Cookie: "auth_redirect=%" },
      });

      const response = await GET(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toContain("/login");
    });

    it("ignores auth_redirect when URL is from disallowed origin (open redirect protection)", async () => {
      const encoded = encodeURIComponent("https://evil.com/callback");
      const request = new Request("http://localhost:3000/auth/callback?code=oauth-code", {
        headers: { Cookie: `auth_redirect=${encoded}` },
      });

      vi.mocked(mockExchangeCodeForSession).mockResolvedValueOnce({
        data: { user: { id: "user-123" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValueOnce({
        data: { id: "user-123", role: "admin", status: "active" },
      });

      const response = await GET(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    });
  });

  describe("OAuth/code exchange flow", () => {
    it("redirects to login with error when no code provided", async () => {
      const request = new Request("http://localhost:3000/auth/callback");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    });

    it("redirects to login with error when code exchange fails", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: { message: "Invalid code" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=invalid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    });

    it("logs a warning (not error) for expected token expiration errors", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: { name: "AuthApiError", message: "Token has expired or is invalid" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=expired");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_expired");
      expect(logWarning).toHaveBeenCalledWith(
        "Token has expired or is invalid",
        expect.objectContaining({
          action: "authCallback.exchangeCode",
          extra: expect.objectContaining({ expectedReason: "expired" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("logs a warning and redirects with expired-link error for expired PKCE flow state", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: { name: "AuthApiError", message: "invalid flow state, flow state has expired" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=expired-flow");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_expired");
      expect(logWarning).toHaveBeenCalledWith(
        "invalid flow state, flow state has expired",
        expect.objectContaining({
          action: "authCallback.exchangeCode",
          extra: expect.objectContaining({ expectedReason: "expired" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("matches Supabase flow_state_not_found code as an expired auth flow", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: {
          name: "AuthApiError",
          code: "flow_state_not_found",
          message: "invalid flow state, no valid flow state found",
        },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=missing-flow");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_expired");
      expect(logWarning).toHaveBeenCalledWith(
        "invalid flow state, no valid flow state found",
        expect.objectContaining({
          action: "authCallback.exchangeCode",
          extra: expect.objectContaining({ expectedReason: "expired" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("matches Supabase expired email link messages as expired auth flow", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: { name: "AuthApiError", message: "Email link is invalid or has expired" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=expired-email-link");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_expired");
      expect(logWarning).toHaveBeenCalledWith(
        "Email link is invalid or has expired",
        expect.objectContaining({
          action: "authCallback.exchangeCode",
          extra: expect.objectContaining({ expectedReason: "expired" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("logs a missing code-verifier (PKCE) failure as Axiom-only warning (no Sentry)", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: {
          name: "AuthApiError",
          message: "invalid request: both auth code and code verifier should be non-empty",
        },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=missing-verifier");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_restart");
      expect(logWarning).toHaveBeenCalledWith(
        "invalid request: both auth code and code verifier should be non-empty",
        expect.objectContaining({
          action: "authCallback.exchangeCode",
          extra: expect.objectContaining({ expectedReason: "missing_verifier" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("logs an error for unexpected auth exchange failures", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: { name: "AuthApiError", message: "Something went wrong" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=bad");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
      expect(logError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Something went wrong" }),
        expect.objectContaining({ action: "authCallback.exchangeCode" }),
      );
      expect(logWarning).not.toHaveBeenCalled();
    });

    it("diverts a sign-in with no profile and no application to the not-registered page", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "new@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({ data: null });
      mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: null });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/auth/not-registered");
    });

    it("never diverts the apply funnel (user_metadata.auth_flow=apply) even with no application yet", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "new@example.com", user_metadata: { auth_flow: "apply" } } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({ data: { id: "user-123", role: "applicant", status: "registered" } });
      mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: null });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    });

    it("redirects admin users to admin dashboard", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "admin@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "admin", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    });

    it("redirects active members to member dashboard", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "member@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/member/dashboard");
    });

    it("redirects inactive members to apply status", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "member@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "member", status: "pending" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    });

    it("redirects an applicant WITH an application to apply status", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "applicant@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "applicant", status: "pending" },
      });
      mockApplicationMaybeSingle.mockResolvedValue({ data: { id: "app-1" }, error: null });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    });

    it("redirects to reset-password when recovery_sent_at is recent (< 10 min)", async () => {
      const recentRecoverySentAt = new Date(Date.now() - 2 * 60 * 1000).toISOString(); // 2 min ago
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", recovery_sent_at: recentRecoverySentAt } },
        error: null,
      });

      const request = new Request("http://localhost:3000/auth/callback?code=recovery-code");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/auth/reset-password");
    });

    it("falls through to profile redirect when recovery_sent_at is old (> 10 min)", async () => {
      const oldRecoverySentAt = new Date(Date.now() - 20 * 60 * 1000).toISOString(); // 20 min ago
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", recovery_sent_at: oldRecoverySentAt } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "user-123", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=recovery-code");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/member/dashboard");
    });

    it("redirects to login when no user returned after successful code exchange", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: null },
        error: null,
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
      expect(logError).toHaveBeenCalledWith(
        "Auth callback: no user returned after successful code exchange",
        expect.objectContaining({ action: "authCallback.exchangeCode" }),
      );
    });

    it("logs a thrown PKCE missing-verifier error as Axiom-only warning (no Sentry)", async () => {
      const pkceError = new Error("Missing code verifier");
      (pkceError as { name: string }).name = "AuthPKCECodeVerifierMissingError";
      mockExchangeCodeForSession.mockRejectedValue(pkceError);

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_restart");
      expect(logWarning).toHaveBeenCalledWith(
        "Missing code verifier",
        expect.objectContaining({
          action: "authCallback.exchangeCode.throw",
          extra: expect.objectContaining({ expectedReason: "missing_verifier" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("logs warning and expired-link redirect when exchangeCodeForSession throws expired flow state", async () => {
      const flowStateError = new Error("invalid flow state, flow state has expired");
      (flowStateError as { name: string }).name = "AuthApiError";
      mockExchangeCodeForSession.mockRejectedValue(flowStateError);

      const request = new Request("http://localhost:3000/auth/callback?code=expired-flow");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_expired");
      expect(logWarning).toHaveBeenCalledWith(
        "invalid flow state, flow state has expired",
        expect.objectContaining({
          action: "authCallback.exchangeCode.throw",
          extra: expect.objectContaining({ expectedReason: "expired" }),
        }),
      );
      expect(logError).not.toHaveBeenCalled();
    });

    it("logs error for unexpected exception thrown by exchangeCodeForSession", async () => {
      mockExchangeCodeForSession.mockRejectedValue(new Error("Network failure"));

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
      expect(logError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ action: "authCallback.exchangeCode.throw" }),
      );
    });

    it("logs error when thrown value is a non-object (string)", async () => {
      // Throwing a string hits isExpectedAuthFlowError's non-object branch (line 19)
      mockExchangeCodeForSession.mockRejectedValue("string error");

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
      expect(logError).toHaveBeenCalledWith(
        "string error",
        expect.objectContaining({ action: "authCallback.exchangeCode.throw" }),
      );
    });
  });

  describe("external redirect (cross-app auth)", () => {
    beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("redirects to external URL from auth_redirect cookie after OAuth", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "member@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid", {
        headers: {
          cookie: "auth_redirect=https%3A%2F%2Fcamp-list.example.com%2Fpost",
        },
      });

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("https://camp-list.example.com/post");
      // Cookie should be cleared
      expect(response.headers.get("set-cookie")).toContain("auth_redirect=");
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    });

    it("redirects to external URL from auth_redirect cookie after magic link", async () => {
      mockVerifyOtp.mockResolvedValue({ error: null });
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "user-123", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=magiclink", {
        headers: {
          cookie: "auth_redirect=https%3A%2F%2Fcamp-list.example.com%2Fmy-listings",
        },
      });

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("https://camp-list.example.com/my-listings");
    });

    it("falls back to profile-based redirect when no auth_redirect cookie", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "admin@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "admin", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    });
  });
});

describe("Auth Callback — additional branch coverage", () => {
  beforeEach(() => vi.resetAllMocks());

  it("prepends origin when auth_redirect cookie starts with '/' (B7 arm0: relative path)", async () => {
    mockExchangeCodeForSession.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });
    mockSelectSingle.mockResolvedValue({
      data: { id: "user-123", role: "admin", status: "active" },
    });

    const request = new Request("http://localhost:3000/auth/callback?code=valid", {
      headers: {
        cookie: "auth_redirect=%2Fadmin%2Fdashboard", // /admin/dashboard (relative)
      },
    });

    const response = await GET(request);
    expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
  });

  it("logs a missing-verifier code-exchange error with no message as warning (B21 arm1)", async () => {
    // Error object matches the PKCE pattern but has no .message property
    mockExchangeCodeForSession.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthPKCECodeVerifierMissingError" },
    });

    const request = new Request("http://localhost:3000/auth/callback?code=bad");

    const response = await GET(request);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_restart");
    expect(logWarning).toHaveBeenCalledWith(
      "Auth flow error",
      expect.objectContaining({
        action: "authCallback.exchangeCode",
        extra: expect.objectContaining({ expectedReason: "missing_verifier" }),
      }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs a thrown non-Error missing-verifier object as warning (B26 arm1)", async () => {
    // Throw a plain object (not an Error instance) that is still a PKCE missing-verifier error
    mockExchangeCodeForSession.mockRejectedValueOnce({ name: "AuthPKCECodeVerifierMissingError" });

    const request = new Request("http://localhost:3000/auth/callback?code=bad");

    const response = await GET(request);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_restart");
    expect(logWarning).toHaveBeenCalledWith(
      "Auth flow error",
      expect.objectContaining({
        action: "authCallback.exchangeCode.throw",
        extra: expect.objectContaining({ expectedReason: "missing_verifier" }),
      }),
    );
    expect(logError).not.toHaveBeenCalled();
  });
});

describe("Auth Callback — relative internal redirect path (B7 arm0)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("prepends origin when auth_redirect cookie is a relative /oauth/consent path (B7 arm0: startsWith '/')", async () => {
    // /oauth/consent paths are the only allowed internal relative paths per login-redirect.ts
    // This triggers cond-expr arm0 (cookieRedirect.startsWith("/") is true)
    mockExchangeCodeForSession.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });

    const oauthPath = encodeURIComponent("/oauth/consent?authorization_id=test-auth");
    const request = new Request("http://localhost:3000/auth/callback?code=valid-code", {
      headers: {
        cookie: `auth_redirect=${oauthPath}`,
      },
    });

    const response = await GET(request);

    // The redirect should prepend the origin to the relative path
    expect(response.headers.get("location")).toBe("http://localhost:3000/oauth/consent?authorization_id=test-auth");
  });
});

describe("Auth Callback — PLAYAOS_BACKEND gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExchangeCodeForSession.mockResolvedValue({ data: { user: { id: "user-123" } }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: { access_token: "session-jwt" } } });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("legacy: routes by the legacy profiles row and never calls PlayaOS", async () => {
    mockSelectSingle.mockResolvedValue({ data: { id: "user-123", role: "admin", status: "active" } });

    const response = await GET(new Request("http://localhost:3000/auth/callback?code=valid-code"));

    expect(response.headers.get("location")).toBe("http://localhost:3000/admin/dashboard");
    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(mockGetProxyMemberProfile).not.toHaveBeenCalled();
  });

  it("playaos: routes by PlayaOS /members/me without reading legacy tables", async () => {
    backendFlag.backend = "playaos";
    mockGetProxyMemberProfile.mockResolvedValue({ role: "member", status: "active" });

    const response = await GET(new Request("http://localhost:3000/auth/callback?code=valid-code"));

    expect(response.headers.get("location")).toBe("http://localhost:3000/member/dashboard");
    expect(mockGetProxyMemberProfile).toHaveBeenCalledWith("session-jwt");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("playaos: an unknown account skips the legacy application check", async () => {
    backendFlag.backend = "playaos";
    mockGetProxyMemberProfile.mockResolvedValue(null);

    const response = await GET(new Request("http://localhost:3000/auth/callback?code=valid-code"));

    expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("playaos: a PlayaOS failure is logged and treated as no profile", async () => {
    backendFlag.backend = "playaos";
    mockGetProxyMemberProfile.mockRejectedValue(new Error("boom"));

    const response = await GET(new Request("http://localhost:3000/auth/callback?code=valid-code"));

    expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "authCallback.playaosProfile" }),
    );
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

// playa-0i3qp.11.92: the callback sets the new session cookies, so no response may sit in a shared cache.
describe("Auth Callback — cache headers", () => {
  const NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

  beforeEach(() => {
    vi.clearAllMocks();
    backendFlag.backend = "legacy";
  });

  it("passes a cache-header sink to the Supabase client", async () => {
    const { createClient } = await import("@/lib/supabase/server");

    await GET(new Request("http://localhost:3000/auth/callback"));

    expect(createClient).toHaveBeenCalledWith({ cacheHeaders: expect.any(Object) });
  });

  it("marks the redirect after a code exchange private and no-store", async () => {
    mockExchangeCodeForSession.mockResolvedValue({ data: { user: null }, error: { message: "Invalid code" } });

    const response = await GET(new Request("http://localhost:3000/auth/callback?code=invalid"));

    expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    expect(response.headers.get("cache-control")).toBe(NO_STORE);
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("expires")).toBe("0");
  });
});
