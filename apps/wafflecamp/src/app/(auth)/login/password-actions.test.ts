import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

// signInWithPassword redirects on success; the real implementation throws
// internally, so a no-op keeps the success path assertable.
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: { PASSWORD_SIGN_IN: "password_sign_in", PASSWORD_RESET_REQUESTED: "password_reset_requested" },
  track: vi.fn(),
}));

vi.mock("@/lib/auth/post-auth", () => ({
  resolvePostAuthRedirect: vi.fn(() => Promise.resolve("/member/dashboard")),
}));

const mockSignInWithPassword = vi.fn();
const mockResetPasswordForEmail = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { signInWithPassword: mockSignInWithPassword, resetPasswordForEmail: mockResetPasswordForEmail },
    }),
  ),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { forgotPassword, signInWithPassword } from "./password-actions";

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password. Please try again.";

function credentials(extra?: Record<string, string>) {
  const formData = new FormData();
  formData.set("email", "member@example.com");
  formData.set("password", "hunter2");
  for (const [key, value] of Object.entries(extra ?? {})) {
    formData.set(key, value);
  }
  return formData;
}

describe("signInWithPassword", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards the captcha token to Supabase", async () => {
    mockSignInWithPassword.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    await signInWithPassword(credentials({ captchaToken: "turnstile-token" }));

    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: "member@example.com",
      password: "hunter2",
      options: { captchaToken: "turnstile-token" },
    });
  });

  it("sends an undefined captcha token when the form omits one", async () => {
    mockSignInWithPassword.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });

    await signInWithPassword(credentials());

    expect(mockSignInWithPassword).toHaveBeenCalledWith(
      expect.objectContaining({ options: { captchaToken: undefined } }),
    );
  });

  it("warns rather than paging Sentry on invalid credentials", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "invalid_credentials", message: "Invalid login credentials", status: 400 },
    });

    const result = await signInWithPassword(credentials());

    expect(result).toEqual({ error: INVALID_CREDENTIALS_MESSAGE });
    expect(logError).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith("password sign-in rejected: invalid credentials", {
      action: "signInWithPassword",
    });
  });

  it("never puts the submitted email in a log payload", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "invalid_credentials", message: "Invalid login credentials", status: 400 },
    });

    await signInWithPassword(credentials({ email: "attacker.controlled@example.com" }));

    const logged = JSON.stringify([vi.mocked(logWarning).mock.calls, vi.mocked(logError).mock.calls]);
    expect(logged).not.toContain("attacker.controlled@example.com");
  });

  it("warns rather than paging Sentry on a captcha rejection", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "captcha_failed", message: "captcha protection: request disallowed" },
    });

    const result = await signInWithPassword(credentials());

    expect(result).toEqual({ error: "CAPTCHA verification failed. Please try again." });
    expect(logError).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith("password sign-in captcha failed", { action: "signInWithPassword" });
  });

  it("surfaces a wait message when Supabase rate limits the attempt", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { status: 429, message: "Request rate limit reached" },
    });

    const result = await signInWithPassword(credentials());

    expect(result).toEqual({ error: "Too many attempts. Please wait a moment and try again." });
    expect(logError).not.toHaveBeenCalled();
  });

  it("still escalates unexpected auth failures to logError", async () => {
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { code: "unexpected_failure", message: "database is on fire", status: 500 },
    });

    const result = await signInWithPassword(credentials());

    expect(result).toEqual({ error: INVALID_CREDENTIALS_MESSAGE });
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ code: "unexpected_failure" }), {
      action: "signInWithPassword",
    });
  });

  it("classifies a thrown invalid-credentials error the same as a returned one", async () => {
    mockSignInWithPassword.mockRejectedValue(
      Object.assign(new Error("Invalid login credentials"), { code: "invalid_credentials", status: 400 }),
    );

    const result = await signInWithPassword(credentials());

    expect(result).toEqual({ error: INVALID_CREDENTIALS_MESSAGE });
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns an error when email or password is missing", async () => {
    const formData = new FormData();
    formData.set("email", "member@example.com");

    const result = await signInWithPassword(formData);

    expect(result).toEqual({ error: "Email and password are required" });
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
  });
});

describe("forgotPassword", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function resetForm(email = "member@example.com") {
    const formData = new FormData();
    formData.set("email", email);
    return formData;
  }

  it("logs a warning, not an error, when Supabase rate-limits the request", async () => {
    // Supabase throttles recovery emails per address; the user just needs to
    // wait. Paging on it produced WAFFLES-ADMIN-62 (16 events, 12 users).
    mockResetPasswordForEmail.mockResolvedValue({
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "For security purposes, you can only request this after 54 seconds.",
      },
    });

    const result = await forgotPassword(resetForm());

    expect(result).toEqual({ success: true });
    expect(logWarning).toHaveBeenCalledWith(
      expect.stringContaining("For security purposes"),
      expect.objectContaining({ action: "forgotPassword" }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("still reports an unexpected Supabase failure as an error", async () => {
    mockResetPasswordForEmail.mockResolvedValue({
      error: { code: "unexpected_failure", status: 500, message: "Database error" },
    });

    await forgotPassword(resetForm());

    expect(logError).toHaveBeenCalled();
  });
});
