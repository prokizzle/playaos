import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock Supabase client
const mockExchangeCodeForSession = vi.fn();
const mockVerifyOtp = vi.fn();
const mockGetUser = vi.fn();
const mockSignOut = vi.fn().mockResolvedValue({ error: null });
const mockSelectSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        exchangeCodeForSession: mockExchangeCodeForSession,
        verifyOtp: mockVerifyOtp,
        getUser: mockGetUser,
        signOut: mockSignOut,
      },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockSelectSingle,
          })),
        })),
      })),
    }),
  ),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

const mockGetAuthSignInSettings = vi.fn().mockResolvedValue({ googleEnabled: true, appleEnabled: true });
vi.mock("@/lib/settings/auth-sign-in", () => ({
  getAuthSignInSettings: () => mockGetAuthSignInSettings(),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { GET } from "./route";

describe("Auth Callback Route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("PKCE flow (magic link with token_hash)", () => {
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

      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
      expect(logWarning).toHaveBeenCalledWith(
        "Token has expired or is invalid",
        expect.objectContaining({ action: "authCallback.exchangeCode" }),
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

    it("redirects to apply when no profile exists (new users)", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "new@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({ data: null });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      // Profile is auto-created by database trigger, callback just redirects
      expect(response.headers.get("location")).toBe("http://localhost:3000/apply");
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

    it("redirects applicants to apply status", async () => {
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "applicant@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "applicant", status: "pending" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("http://localhost:3000/apply/status");
    });
  });

  describe("external redirect (cross-app auth)", () => {
    it("redirects to external URL from auth_redirect cookie after OAuth", async () => {
      vi.stubEnv("ALLOWED_REDIRECT_ORIGINS", "https://classifieds.example.com");
      mockExchangeCodeForSession.mockResolvedValue({
        data: { user: { id: "user-123", email: "member@example.com" } },
        error: null,
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "member-1", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid", {
        headers: {
          cookie: "auth_redirect=https%3A%2F%2Fclassifieds.example.com%2Fpost",
        },
      });

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("https://classifieds.example.com/post");
      // Cookie should be cleared
      expect(response.headers.get("set-cookie")).toContain("auth_redirect=");
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");

      vi.unstubAllEnvs();
    });

    it("redirects to external URL from auth_redirect cookie after magic link", async () => {
      vi.stubEnv("ALLOWED_REDIRECT_ORIGINS", "https://classifieds.example.com");
      mockVerifyOtp.mockResolvedValue({ error: null });
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-123" } },
      });
      mockSelectSingle.mockResolvedValue({
        data: { id: "user-123", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?token_hash=abc123&type=magiclink", {
        headers: {
          cookie: "auth_redirect=https%3A%2F%2Fclassifieds.example.com%2Fmy-listings",
        },
      });

      const response = await GET(request);

      expect(response.headers.get("location")).toBe("https://classifieds.example.com/my-listings");

      vi.unstubAllEnvs();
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

  describe("OAuth provider disabled", () => {
    it("redirects to login and signs out when Google is disabled", async () => {
      mockGetAuthSignInSettings.mockResolvedValueOnce({ googleEnabled: false, appleEnabled: false });
      mockExchangeCodeForSession.mockResolvedValueOnce({
        data: {
          user: {
            id: "user-123",
            email: "user@example.com",
            identities: [{ provider: "google" }],
          },
        },
        error: null,
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(mockSignOut).toHaveBeenCalled();
      expect(response.headers.get("location")).toBe("http://localhost:3000/login?error=auth_failed");
    });

    it("allows sign-in when provider is enabled", async () => {
      mockGetAuthSignInSettings.mockResolvedValueOnce({ googleEnabled: true, appleEnabled: false });
      mockExchangeCodeForSession.mockResolvedValueOnce({
        data: {
          user: {
            id: "user-123",
            email: "user@example.com",
            identities: [{ provider: "google" }],
          },
        },
        error: null,
      });
      mockSelectSingle.mockResolvedValueOnce({
        data: { id: "member-1", role: "member", status: "active" },
      });

      const request = new Request("http://localhost:3000/auth/callback?code=valid");

      const response = await GET(request);

      expect(mockSignOut).not.toHaveBeenCalled();
      expect(response.headers.get("location")).toBe("http://localhost:3000/member/dashboard");
    });
  });
});
