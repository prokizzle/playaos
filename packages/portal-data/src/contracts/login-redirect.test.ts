import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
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
  requireInternalRedirectPath,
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
      expect(getAuthCallbackUrl("https://app.example.com")).toBe("https://app.example.com/auth/callback");
      expect(getAuthCallbackUrl("http://localhost:3000")).toBe("http://localhost:3000/auth/callback");
    });

    it("strips trailing slash from origin", () => {
      expect(getAuthCallbackUrl("https://app.example.com/")).toBe("https://app.example.com/auth/callback");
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
      const encoded = encodeURIComponent("https://app.example.com/post");
      expect(parseRedirectCookie(`auth_redirect=${encoded}`)).toBe("https://app.example.com/post");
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
      process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
      const encoded = encodeURIComponent("https://app.example.com/post");
      expect(getValidExternalRedirectUrl(`auth_redirect=${encoded}`)).toBe("https://app.example.com/post");
      delete process.env.NEXT_PUBLIC_APP_URL;
    });

    it("returns null when URL is from disallowed origin", () => {
      const encoded = encodeURIComponent("https://evil.com/callback");
      expect(getValidExternalRedirectUrl(`auth_redirect=${encoded}`)).toBeNull();
    });
  });

  describe("isAllowedExternalRedirectUrl", () => {
    it("allows app URL and localhost when env set", () => {
      process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
      expect(isAllowedExternalRedirectUrl("https://app.example.com/dashboard")).toBe(true);
      expect(isAllowedExternalRedirectUrl("http://localhost:3000/")).toBe(true);
      delete process.env.NEXT_PUBLIC_APP_URL;
    });

    it("rejects unknown origins", () => {
      expect(isAllowedExternalRedirectUrl("https://evil.com/path")).toBe(false);
      expect(isAllowedExternalRedirectUrl("https://phishing.example.com.evil.com/")).toBe(false);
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
      expect(getLoginUrl("https://app.example.com")).toBe("https://app.example.com/login");
    });

    it("builds login URL with error param", () => {
      expect(getLoginUrl("https://app.example.com", "auth_failed")).toBe(
        "https://app.example.com/login?error=auth_failed",
      );
    });
  });
});

describe("isAllowedExternalRedirectUrl — invalid URL", () => {
  it("returns false for a non-URL string", () => {
    expect(isAllowedExternalRedirectUrl("not-a-url")).toBe(false);
    expect(isAllowedExternalRedirectUrl("")).toBe(false);
  });
});

describe("isAllowedExternalRedirectUrl — verified custom domains (ADR-090)", () => {
  it("allows origins passed as extraOrigins and still rejects unverified hosts", () => {
    expect(isAllowedExternalRedirectUrl("https://wafflecamp.com/member", ["https://wafflecamp.com"])).toBe(true);
    expect(isAllowedExternalRedirectUrl("https://evil.com/x", ["https://wafflecamp.com"])).toBe(false);
  });

  it("does not HTTPS→HTTP downgrade verified extraOrigins", () => {
    expect(isAllowedExternalRedirectUrl("http://wafflecamp.com/member", ["https://wafflecamp.com"])).toBe(false);
  });
});

describe("getAllowedExternalOrigins — ALLOWED_REDIRECT_ORIGINS env", () => {
  it("includes extra origins from ALLOWED_REDIRECT_ORIGINS", () => {
    process.env.ALLOWED_REDIRECT_ORIGINS = "https://extra.example.com, https://other.example.com";
    expect(isAllowedExternalRedirectUrl("https://extra.example.com/path")).toBe(true);
    expect(isAllowedExternalRedirectUrl("https://other.example.com/path")).toBe(true);
    delete process.env.ALLOWED_REDIRECT_ORIGINS;
  });
});

describe("requireInternalRedirectPath", () => {
  it("does not throw for valid internal redirect paths", () => {
    expect(() => requireInternalRedirectPath("/apply", "redirectPath")).not.toThrow();
    expect(() => requireInternalRedirectPath("/admin/dashboard", "redirectPath")).not.toThrow();
    expect(() => requireInternalRedirectPath("/member/dashboard", "redirectPath")).not.toThrow();
    expect(() => requireInternalRedirectPath("/apply/status", "redirectPath")).not.toThrow();
  });

  it("throws ContractError for an invalid path", () => {
    expect(() => requireInternalRedirectPath("/unknown", "redirectPath")).toThrow(ContractError);
    expect(() => requireInternalRedirectPath("/", "redirectPath")).toThrow(ContractError);
  });

  it("includes the name and invalid path in the error message", () => {
    expect(() => requireInternalRedirectPath("/bad-path", "myParam")).toThrow(/myParam.*\/bad-path/);
  });
});
