import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_CALLBACK_PATH,
  AUTH_REDIRECT_COOKIE_MAX_AGE,
  AUTH_REDIRECT_COOKIE_NAME,
  getAuthCallbackUrl,
  getLoginUrl,
  getRedirectPathForProfile,
  getValidExternalRedirectUrl,
  getValidLoginRedirectFromQuery,
  getValidRedirectUrl,
  INTERNAL_REDIRECT_PATHS,
  isAllowedExternalRedirectUrl,
  isAllowedInternalRedirectPath,
  LOGIN_ERROR_AUTH_EXPIRED,
  LOGIN_ERROR_AUTH_FAILED,
  LOGIN_ERROR_AUTH_RESTART,
  parseRedirectCookie,
  REDIRECT_PATH_ADMIN,
  REDIRECT_PATH_DEFAULT,
  REDIRECT_PATH_MEMBER_ACTIVE,
  REDIRECT_PATH_NO_PROFILE,
  requireInternalRedirectPath,
} from "./login-redirect";

describe("login-redirect contract", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("constants", () => {
    it("exports expected cookie and path constants", () => {
      expect(AUTH_REDIRECT_COOKIE_NAME).toBe("auth_redirect");
      expect(AUTH_REDIRECT_COOKIE_MAX_AGE).toBe(600);
      expect(AUTH_CALLBACK_PATH).toBe("/auth/callback");
      expect(LOGIN_ERROR_AUTH_FAILED).toBe("auth_failed");
      expect(LOGIN_ERROR_AUTH_EXPIRED).toBe("auth_expired");
      expect(LOGIN_ERROR_AUTH_RESTART).toBe("auth_restart");
    });

    it("exports internal redirect paths", () => {
      expect(INTERNAL_REDIRECT_PATHS).toContain("/apply");
      expect(INTERNAL_REDIRECT_PATHS).toContain("/apply/status");
      expect(INTERNAL_REDIRECT_PATHS).toContain("/admin/dashboard");
      expect(INTERNAL_REDIRECT_PATHS).toContain("/member/dashboard");
    });
  });

  describe("getAuthCallbackUrl", () => {
    it("builds callback URL from origin", () => {
      expect(getAuthCallbackUrl("https://wafflecamp.com")).toBe("https://wafflecamp.com/auth/callback");
      expect(getAuthCallbackUrl("http://localhost:3000")).toBe("http://localhost:3000/auth/callback");
    });

    it("strips trailing slash from origin", () => {
      expect(getAuthCallbackUrl("https://wafflecamp.com/")).toBe("https://wafflecamp.com/auth/callback");
    });

    it("throws when origin is empty", () => {
      expect(() => getAuthCallbackUrl("")).toThrow("origin must not be empty");
    });
  });

  describe("getRedirectPathForProfile", () => {
    it("returns /apply when no profile", () => {
      expect(getRedirectPathForProfile({ role: null, status: null })).toBe(REDIRECT_PATH_NO_PROFILE);
    });

    it("returns admin dashboard for admin role regardless of status", () => {
      expect(getRedirectPathForProfile({ role: "admin", status: "active" })).toBe(REDIRECT_PATH_ADMIN);
      expect(getRedirectPathForProfile({ role: "admin", status: "approved" })).toBe(REDIRECT_PATH_ADMIN);
    });

    it("returns member dashboard for active member", () => {
      expect(getRedirectPathForProfile({ role: "member", status: "active" })).toBe(REDIRECT_PATH_MEMBER_ACTIVE);
    });

    it("returns member dashboard for approved member (e.g. post-refund returning member)", () => {
      // Regression: approved members were previously sent to /apply/status, causing them to
      // create a new draft application which broke the payment webhook trigger on re-payment.
      expect(getRedirectPathForProfile({ role: "member", status: "approved" })).toBe(REDIRECT_PATH_MEMBER_ACTIVE);
    });

    it("returns REDIRECT_PATH_DEFAULT when member has null status (covers ?? '' fallback in status check)", () => {
      expect(getRedirectPathForProfile({ role: "member", status: null as unknown as string })).toBe(
        REDIRECT_PATH_DEFAULT,
      );
    });

    it("returns apply/status for applicants and members in non-portal statuses", () => {
      expect(getRedirectPathForProfile({ role: "applicant", status: "pending" })).toBe(REDIRECT_PATH_DEFAULT);
      expect(getRedirectPathForProfile({ role: "member", status: "pending" })).toBe(REDIRECT_PATH_DEFAULT);
      expect(getRedirectPathForProfile({ role: "member", status: "registered" })).toBe(REDIRECT_PATH_DEFAULT);
      expect(getRedirectPathForProfile({ role: "member", status: "waitlisted" })).toBe(REDIRECT_PATH_DEFAULT);
      expect(getRedirectPathForProfile({ role: "member", status: "rejected" })).toBe(REDIRECT_PATH_DEFAULT);
    });
  });

  describe("parseRedirectCookie", () => {
    it("returns null when header is null", () => {
      expect(parseRedirectCookie(null)).toBeNull();
    });

    it("returns null when no auth_redirect cookie", () => {
      expect(parseRedirectCookie("other=value; session=abc")).toBeNull();
    });

    it("returns decoded URL when cookie present", () => {
      const encoded = encodeURIComponent("https://camp-list.example.com/post");
      expect(parseRedirectCookie(`auth_redirect=${encoded}`)).toBe("https://camp-list.example.com/post");
    });

    it("returns null when decode fails", () => {
      expect(parseRedirectCookie("auth_redirect=%")).toBeNull();
    });
  });

  describe("getValidExternalRedirectUrl", () => {
    it("returns null when no cookie", () => {
      expect(getValidExternalRedirectUrl(null)).toBeNull();
    });

    it("returns URL when from allowed origin", () => {
      const encoded = encodeURIComponent("https://camp-list.example.com/post");
      expect(getValidExternalRedirectUrl(`auth_redirect=${encoded}`)).toBe("https://camp-list.example.com/post");
    });

    it("returns null when URL is from disallowed origin", () => {
      const encoded = encodeURIComponent("https://evil.com/callback");
      expect(getValidExternalRedirectUrl(`auth_redirect=${encoded}`)).toBeNull();
    });
  });

  describe("isAllowedExternalRedirectUrl", () => {
    it("allows root domain, camp-list, and local origins", () => {
      expect(isAllowedExternalRedirectUrl("https://camp-list.example.com/post")).toBe(true);
      expect(isAllowedExternalRedirectUrl("https://wafflecamp.com/dashboard")).toBe(true);
      expect(isAllowedExternalRedirectUrl("http://localhost:3000/")).toBe(true);
      expect(isAllowedExternalRedirectUrl("https://local.wafflecamp.com/")).toBe(true);
    });

    it("rejects the Camp List origin when NEXT_PUBLIC_CAMP_LIST_URL is unset", () => {
      vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
      expect(isAllowedExternalRedirectUrl("https://camp-list.example.com/post")).toBe(false);
      expect(isAllowedExternalRedirectUrl("https://wafflecamp.com/dashboard")).toBe(true);
    });

    it("rejects unknown origins", () => {
      expect(isAllowedExternalRedirectUrl("https://evil.com/path")).toBe(false);
      expect(isAllowedExternalRedirectUrl("https://phishing.wafflecamp.com.evil.com/")).toBe(false);
    });
  });

  describe("isAllowedInternalRedirectPath", () => {
    it("returns true for contract paths", () => {
      expect(isAllowedInternalRedirectPath("/apply")).toBe(true);
      expect(isAllowedInternalRedirectPath("/apply/status")).toBe(true);
      expect(isAllowedInternalRedirectPath("/admin/dashboard")).toBe(true);
      expect(isAllowedInternalRedirectPath("/member/dashboard")).toBe(true);
    });

    it("returns false for other paths", () => {
      expect(isAllowedInternalRedirectPath("/admin")).toBe(false);
      expect(isAllowedInternalRedirectPath("/")).toBe(false);
    });
  });

  describe("getValidLoginRedirectFromQuery", () => {
    it("allows external, oauth consent, and internal contract paths", () => {
      expect(getValidLoginRedirectFromQuery("https://wafflecamp.com/about")).toBe("https://wafflecamp.com/about");
      expect(getValidLoginRedirectFromQuery("/oauth/consent?authorization_id=abc")).toBe(
        "/oauth/consent?authorization_id=abc",
      );
      expect(getValidLoginRedirectFromQuery("/member/dashboard")).toBe("/member/dashboard");
      expect(getValidLoginRedirectFromQuery("/member/dashboard?tab=dues")).toBe("/member/dashboard?tab=dues");
    });

    it("rejects unknown paths", () => {
      expect(getValidLoginRedirectFromQuery("/admin")).toBe(null);
      expect(getValidLoginRedirectFromQuery("https://evil.com")).toBe(null);
      expect(getValidLoginRedirectFromQuery(undefined)).toBe(null);
    });

    it("returns null for whitespace-only string (covers !trimmed branch)", () => {
      expect(getValidLoginRedirectFromQuery("   ")).toBe(null);
    });
  });

  describe("getValidRedirectUrl", () => {
    it("returns null when no cookie header", () => {
      expect(getValidRedirectUrl(null)).toBeNull();
    });

    it("returns external URL from allowed origin", () => {
      const encoded = encodeURIComponent("https://camp-list.example.com/path");
      expect(getValidRedirectUrl(`auth_redirect=${encoded}`)).toBe("https://camp-list.example.com/path");
    });

    it("returns internal relative path from allowed prefix", () => {
      const encoded = encodeURIComponent("/oauth/consent?authorization_id=abc");
      expect(getValidRedirectUrl(`auth_redirect=${encoded}`)).toBe("/oauth/consent?authorization_id=abc");
    });

    it("returns null for disallowed URL", () => {
      const encoded = encodeURIComponent("https://evil.com/path");
      expect(getValidRedirectUrl(`auth_redirect=${encoded}`)).toBeNull();
    });
  });

  describe("requireInternalRedirectPath", () => {
    it("does not throw for valid internal paths", () => {
      expect(() => requireInternalRedirectPath("/apply", "redirect")).not.toThrow();
      expect(() => requireInternalRedirectPath("/admin/dashboard", "redirect")).not.toThrow();
      expect(() => requireInternalRedirectPath("/member/dashboard", "redirect")).not.toThrow();
    });

    it("throws for invalid paths", () => {
      expect(() => requireInternalRedirectPath("/admin", "redirect")).toThrow();
      expect(() => requireInternalRedirectPath("/evil", "redirect")).toThrow();
    });
  });

  describe("getLoginUrl", () => {
    it("builds login URL without error", () => {
      expect(getLoginUrl("https://wafflecamp.com")).toBe("https://wafflecamp.com/login");
    });

    it("builds login URL with error param", () => {
      expect(getLoginUrl("https://wafflecamp.com", LOGIN_ERROR_AUTH_FAILED)).toBe(
        "https://wafflecamp.com/login?error=auth_failed",
      );
    });

    it("builds login URL with expired auth error param", () => {
      expect(getLoginUrl("https://wafflecamp.com", LOGIN_ERROR_AUTH_EXPIRED)).toBe(
        "https://wafflecamp.com/login?error=auth_expired",
      );
    });
  });
});
