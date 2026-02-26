import { describe, expect, it } from "vitest";

import {
  AUTH_CALLBACK_PATH,
  AUTH_REDIRECT_COOKIE_MAX_AGE,
  AUTH_REDIRECT_COOKIE_NAME,
  getAuthCallbackUrl,
  getLoginUrl,
  getRedirectPathForProfile,
  getValidExternalRedirectUrl,
  INTERNAL_REDIRECT_PATHS,
  isAllowedExternalRedirectUrl,
  isAllowedInternalRedirectPath,
  parseRedirectCookie,
  REDIRECT_PATH_ADMIN,
  REDIRECT_PATH_DEFAULT,
  REDIRECT_PATH_MEMBER_ACTIVE,
  REDIRECT_PATH_NO_PROFILE,
} from "./login-redirect";

describe("login-redirect contract", () => {
  describe("constants", () => {
    it("exports expected cookie and path constants", () => {
      expect(AUTH_REDIRECT_COOKIE_NAME).toBe("auth_redirect");
      expect(AUTH_REDIRECT_COOKIE_MAX_AGE).toBe(600);
      expect(AUTH_CALLBACK_PATH).toBe("/auth/callback");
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
      expect(getAuthCallbackUrl("https://app.wafflecamp.com")).toBe("https://app.wafflecamp.com/auth/callback");
      expect(getAuthCallbackUrl("http://localhost:3000")).toBe("http://localhost:3000/auth/callback");
    });

    it("strips trailing slash from origin", () => {
      expect(getAuthCallbackUrl("https://app.wafflecamp.com/")).toBe("https://app.wafflecamp.com/auth/callback");
    });

    it("throws when origin is empty", () => {
      expect(() => getAuthCallbackUrl("")).toThrow("origin must not be empty");
    });
  });

  describe("getRedirectPathForProfile", () => {
    it("returns /apply when no profile", () => {
      expect(getRedirectPathForProfile({ role: null, status: null })).toBe(REDIRECT_PATH_NO_PROFILE);
    });

    it("returns admin dashboard for admin role", () => {
      expect(getRedirectPathForProfile({ role: "admin", status: "active" })).toBe(REDIRECT_PATH_ADMIN);
      expect(getRedirectPathForProfile({ role: "super_admin", status: "active" })).toBe(REDIRECT_PATH_ADMIN);
    });

    it("returns member dashboard for active member", () => {
      expect(getRedirectPathForProfile({ role: "member", status: "active" })).toBe(REDIRECT_PATH_MEMBER_ACTIVE);
    });

    it("returns apply/status for applicant or inactive member", () => {
      expect(getRedirectPathForProfile({ role: "applicant", status: "pending" })).toBe(REDIRECT_PATH_DEFAULT);
      expect(getRedirectPathForProfile({ role: "member", status: "pending" })).toBe(REDIRECT_PATH_DEFAULT);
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
    it("allows camp-list and app origins", () => {
      expect(isAllowedExternalRedirectUrl("https://camp-list.example.com/post")).toBe(true);
      expect(isAllowedExternalRedirectUrl("https://app.wafflecamp.com/dashboard")).toBe(true);
      expect(isAllowedExternalRedirectUrl("http://localhost:3000/")).toBe(true);
      expect(isAllowedExternalRedirectUrl("https://local.wafflecamp.com/")).toBe(true);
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

  describe("getLoginUrl", () => {
    it("builds login URL without error", () => {
      expect(getLoginUrl("https://app.wafflecamp.com")).toBe("https://app.wafflecamp.com/login");
    });

    it("builds login URL with error param", () => {
      expect(getLoginUrl("https://app.wafflecamp.com", "auth_failed")).toBe(
        "https://app.wafflecamp.com/login?error=auth_failed",
      );
    });
  });
});
