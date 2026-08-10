// @vitest-environment node

import { describe, expect, it } from "vitest";

import { isCaptchaError, isInvalidCredentialsError, isRateLimitError } from "./supabase-auth-errors";

describe("isInvalidCredentialsError", () => {
  it("matches GoTrue invalid_credentials code", () => {
    expect(isInvalidCredentialsError({ code: "invalid_credentials", message: "Invalid login credentials" })).toBe(true);
  });

  it("matches the classic message when code is missing", () => {
    expect(isInvalidCredentialsError({ message: "Invalid login credentials" })).toBe(true);
  });

  it("rejects unrelated failures", () => {
    expect(isInvalidCredentialsError({ code: "unexpected_failure", message: "boom" })).toBe(false);
    expect(isInvalidCredentialsError(null)).toBe(false);
  });
});

describe("isCaptchaError", () => {
  it("matches captcha codes and messages", () => {
    expect(isCaptchaError({ code: "captcha_failed" })).toBe(true);
    expect(isCaptchaError({ code: "captcha_required" })).toBe(true);
    expect(isCaptchaError({ message: "Captcha verification failed" })).toBe(true);
  });
});

describe("isRateLimitError", () => {
  it("matches rate-limit codes", () => {
    expect(isRateLimitError({ code: "over_request_rate_limit" })).toBe(true);
    expect(isRateLimitError({ code: "over_email_send_rate_limit" })).toBe(true);
    expect(isRateLimitError({ message: "Too many requests" })).toBe(true);
  });
});
