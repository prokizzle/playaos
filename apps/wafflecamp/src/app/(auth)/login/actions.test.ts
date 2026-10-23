import { beforeEach, describe, expect, it, vi } from "vitest";

// Stub environment
vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

// Mock next/navigation
vi.mock("next/navigation", () => ({}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock next/headers
vi.mock("next/headers", () => ({
  headers: vi.fn(() =>
    Promise.resolve({
      get: vi.fn(() => "http://localhost:3000"),
    }),
  ),
}));

// Mock Supabase client
const mockSignInWithOtp = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        signInWithOtp: mockSignInWithOtp,
      },
    }),
  ),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { signInWithMagicLink } from "./actions";

describe("signInWithMagicLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when email is not provided", async () => {
    const formData = new FormData();

    const result = await signInWithMagicLink(formData);

    expect(result).toEqual({ error: "Email is required" });
  });

  it("returns error when empty string email is provided", async () => {
    const formData = new FormData();
    formData.set("email", "");

    const result = await signInWithMagicLink(formData);

    expect(result).toEqual({ error: "Email is required" });
  });

  it("calls Supabase signInWithOtp with correct parameters", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    await signInWithMagicLink(formData);

    expect(mockSignInWithOtp).toHaveBeenCalledWith({
      email: "test@example.com",
      options: {
        emailRedirectTo: "http://localhost:3000/auth/callback",
        shouldCreateUser: false,
      },
    });
  });

  it("uses fallback emailRedirectTo when NEXT_PUBLIC_APP_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    mockSignInWithOtp.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set("email", "u@example.com");

    await signInWithMagicLink(formData);

    expect(mockSignInWithOtp).toHaveBeenCalledWith({
      email: "u@example.com",
      options: {
        emailRedirectTo: "https://wafflecamp.com/auth/callback",
        shouldCreateUser: false,
      },
    });

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  });

  it("returns rate-limit message and logs as warning when OTP is rate-limited", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { code: "over_email_send_rate_limit", message: "email rate limit exceeded" },
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalledWith("email rate limit exceeded", {
      action: "signInWithMagicLink",
      extra: { code: "over_email_send_rate_limit" },
    });
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "Please wait a moment before requesting another sign-in link.",
    });
  });

  it("returns rate-limit message and logs as warning for Supabase max-frequency messages", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { message: "For security purposes you can only request this after 14 seconds" },
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalledWith("For security purposes you can only request this after 14 seconds", {
      action: "signInWithMagicLink",
      extra: { code: undefined },
    });
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "Please wait a moment before requesting another sign-in link.",
    });
  });

  it("returns email delivery error message and logs as warning for SMTP rejection", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { code: "unexpected_failure", status: 500, message: "Error sending magic link email" },
    });

    const formData = new FormData();
    formData.set("email", "bounce@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "We couldn't deliver to that email address. Please check it and try again.",
    });
  });

  it("returns captcha error message and logs as warning for captcha failure", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { code: "captcha_failed", message: "captcha protection: request disallowed" },
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "CAPTCHA verification failed. Please try again.",
    });
  });

  it("logs unexpected Supabase errors to logError", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { code: "unexpected_failure", message: "Database error" },
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ code: "unexpected_failure", message: "Database error" }),
      expect.objectContaining({ action: "signInWithMagicLink", extra: { email: "test@example.com" } }),
    );
    expect(logWarning).not.toHaveBeenCalled();
    expect(result).toEqual({ error: "Database error" });
  });

  it("returns success on successful OTP send", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(result).toEqual({ success: true });
  });

  it("reports unexpected errors to Sentry when OTP call throws", async () => {
    mockSignInWithOtp.mockRejectedValue(new Error("Network failure"));

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "signInWithMagicLink", extra: { email: "test@example.com" } }),
    );
    expect(result).toEqual({ error: "Network failure" });
  });

  it("classifies thrown rate-limit errors as warnings", async () => {
    mockSignInWithOtp.mockRejectedValue({
      code: "over_email_send_rate_limit",
      message: "email rate limit exceeded",
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalledWith("email rate limit exceeded", {
      action: "signInWithMagicLink",
      extra: { code: "over_email_send_rate_limit" },
    });
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "Please wait a moment before requesting another sign-in link.",
    });
  });

  it("classifies thrown email delivery errors as warnings", async () => {
    mockSignInWithOtp.mockRejectedValue({
      code: "unexpected_failure",
      status: 500,
      message: "Error sending magic link email",
    });

    const formData = new FormData();
    formData.set("email", "bounce@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "We couldn't deliver to that email address. Please check it and try again.",
    });
  });

  it("classifies thrown captcha errors as warnings", async () => {
    mockSignInWithOtp.mockRejectedValue({
      code: "captcha_failed",
      message: "captcha protection: request disallowed",
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: "CAPTCHA verification failed. Please try again.",
    });
  });

  it("returns generic message when OTP call throws a non-Error value", async () => {
    mockSignInWithOtp.mockRejectedValue("string error");

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logError).toHaveBeenCalled();
    expect(result).toEqual({ error: "An unexpected error occurred" });
  });

  it("returns generic message when OTP call throws null", async () => {
    mockSignInWithOtp.mockRejectedValue(null);

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logError).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: "signInWithMagicLink", extra: { email: "test@example.com" } }),
    );
    expect(result).toEqual({ error: "An unexpected error occurred" });
  });
});
