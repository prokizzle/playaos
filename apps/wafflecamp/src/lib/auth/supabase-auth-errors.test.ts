import { describe, expect, it } from "vitest";

import {
  authErrorMessage,
  isCaptchaError,
  isEmailDeliveryError,
  isInvalidCredentialsError,
  isRateLimitError,
  isSamePasswordError,
  isWeakPasswordError,
} from "./supabase-auth-errors";

describe("isRateLimitError", () => {
  it("matches over_email_send_rate_limit code", () => {
    expect(isRateLimitError({ code: "over_email_send_rate_limit" })).toBe(true);
  });

  it("matches over_request_rate_limit code", () => {
    expect(isRateLimitError({ code: "over_request_rate_limit" })).toBe(true);
  });

  it("matches HTTP 429 status", () => {
    expect(isRateLimitError({ status: 429 })).toBe(true);
  });

  it("matches a rate-limit message", () => {
    expect(isRateLimitError({ message: "For security purposes you can only request this after 14 seconds" })).toBe(
      true,
    );
    expect(isRateLimitError({ message: "email rate limit exceeded" })).toBe(true);
  });

  it("matches the comma form Supabase actually sends (WAFFLES-ADMIN-62)", () => {
    expect(isRateLimitError({ message: "For security purposes, you can only request this after 54 seconds." })).toBe(
      true,
    );
  });

  it("does not match unrelated errors or non-objects", () => {
    expect(isRateLimitError({ code: "unexpected_failure" })).toBe(false);
    expect(isRateLimitError(null)).toBe(false);
    expect(isRateLimitError("rate limit")).toBe(false);
  });
});

describe("isCaptchaError", () => {
  it("matches captcha_failed code", () => {
    expect(isCaptchaError({ code: "captcha_failed" })).toBe(true);
  });

  it("matches a captcha message", () => {
    expect(isCaptchaError({ message: "captcha protection: request disallowed" })).toBe(true);
  });

  it("does not match unrelated errors", () => {
    expect(isCaptchaError({ code: "unexpected_failure" })).toBe(false);
    expect(isCaptchaError(undefined)).toBe(false);
  });
});

describe("isEmailDeliveryError", () => {
  it("matches the recovery email SMTP rejection (WAFFLES-ADMIN-62)", () => {
    expect(
      isEmailDeliveryError({ code: "unexpected_failure", status: 500, message: "Error sending recovery email" }),
    ).toBe(true);
  });

  it("matches the confirmation email SMTP rejection (WAFFLES-ADMIN-5K)", () => {
    expect(
      isEmailDeliveryError({ code: "unexpected_failure", status: 500, message: "Error sending confirmation email" }),
    ).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(isEmailDeliveryError({ message: "error sending magic link email" })).toBe(true);
  });

  it("does not match unrelated 500s or non-objects", () => {
    expect(isEmailDeliveryError({ code: "unexpected_failure", status: 500, message: "Database error" })).toBe(false);
    expect(isEmailDeliveryError({ message: "rate limit exceeded" })).toBe(false);
    expect(isEmailDeliveryError(null)).toBe(false);
    expect(isEmailDeliveryError("Error sending recovery email")).toBe(false);
  });
});

describe("isInvalidCredentialsError", () => {
  it("matches the wrong-password rejection (WAFFLES-ADMIN-4G)", () => {
    expect(
      isInvalidCredentialsError({ code: "invalid_credentials", status: 400, message: "Invalid login credentials" }),
    ).toBe(true);
  });

  it("matches on message alone when the code is absent", () => {
    expect(isInvalidCredentialsError({ status: 400, message: "Invalid login credentials" })).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(isInvalidCredentialsError({ message: "invalid login credentials" })).toBe(true);
  });

  it("does not match unrelated auth failures or non-objects", () => {
    expect(isInvalidCredentialsError({ code: "unexpected_failure", status: 500, message: "Database error" })).toBe(
      false,
    );
    expect(isInvalidCredentialsError({ code: "captcha_failed", message: "captcha protection" })).toBe(false);
    expect(isInvalidCredentialsError(null)).toBe(false);
    expect(isInvalidCredentialsError("Invalid login credentials")).toBe(false);
  });
});

describe("isWeakPasswordError", () => {
  it("matches the AuthWeakPasswordError code (WAFFLES-ADMIN-7Z)", () => {
    expect(
      isWeakPasswordError({ code: "weak_password", status: 422, message: "Password should contain at least" }),
    ).toBe(true);
  });

  it("matches on message alone when the code is absent", () => {
    expect(
      isWeakPasswordError({
        status: 422,
        message: "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz",
      }),
    ).toBe(true);
  });

  it("does not match unrelated failures or non-objects", () => {
    expect(isWeakPasswordError({ code: "unexpected_failure", message: "Database error" })).toBe(false);
    expect(isWeakPasswordError(null)).toBe(false);
    expect(isWeakPasswordError("weak_password")).toBe(false);
  });
});

describe("isSamePasswordError", () => {
  it("matches the reused-password rejection (WAFFLES-ADMIN-7K)", () => {
    expect(
      isSamePasswordError({
        code: "same_password",
        status: 422,
        message: "New password should be different from the old password.",
      }),
    ).toBe(true);
  });

  it("matches on message alone when the code is absent", () => {
    expect(isSamePasswordError({ message: "New password should be different from the old password." })).toBe(true);
  });

  it("does not match unrelated failures or non-objects", () => {
    expect(isSamePasswordError({ code: "weak_password", message: "Password should contain" })).toBe(false);
    expect(isSamePasswordError(null)).toBe(false);
  });
});

describe("authErrorMessage", () => {
  it("returns the message when it is a non-empty string", () => {
    expect(authErrorMessage({ message: "Password should contain" }, "fallback")).toBe("Password should contain");
  });

  it("falls back when the message is missing, empty, or not a string", () => {
    expect(authErrorMessage({ code: "weak_password" }, "fallback")).toBe("fallback");
    expect(authErrorMessage({ message: "" }, "fallback")).toBe("fallback");
    expect(authErrorMessage({ message: 42 }, "fallback")).toBe("fallback");
    expect(authErrorMessage(null, "fallback")).toBe("fallback");
    expect(authErrorMessage("boom", "fallback")).toBe("fallback");
  });
});
