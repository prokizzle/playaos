// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { addBreadcrumb, captureException, captureMessage, flush } from "@sentry/nextjs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupabaseAuthForm } from "./supabase-auth-form";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
}));

vi.mock("@sentry/nextjs", () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  flush: vi.fn().mockResolvedValue(true),
}));

const signInWithOtp = vi.fn();
const verifyOtp = vi.fn();
const signInWithOAuth = vi.fn();
const signInWithPassword = vi.fn();
const signUp = vi.fn();
const getSession = vi.fn().mockResolvedValue({ data: { session: null }, error: null });

vi.mock("@/lib/supabase/browser", () => ({
  createBrowserSupabaseClient: () => ({
    auth: { signInWithOtp, verifyOtp, getSession, signInWithPassword, signInWithOAuth, signUp },
  }),
}));

vi.mock("@/components/turnstile-widget", () => ({
  TurnstileWidget: ({ onVerify }: { onVerify: (token: string) => void; onExpire?: () => void }) => (
    <button type="button" onClick={() => onVerify("test-captcha-token")}>
      Solve captcha
    </button>
  ),
}));

const baseProps = {
  title: "Sign in",
  signUpTitle: "Create account",
  defaultView: "sign-in" as const,
  signInHref: "#",
  signUpHref: "#",
  completePath: "/complete",
  ssoCallbackPath: "/sso-callback",
};

function gotoPasscode() {
  render(<SupabaseAuthForm {...baseProps} />);
  fireEvent.click(screen.getByText("Email me a one-time code instead"));
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@camp.org" } });
}

describe("SupabaseAuthForm passcode flow", () => {
  beforeEach(() => {
    signInWithOtp.mockReset();
    verifyOtp.mockReset();
    push.mockReset();
    vi.mocked(captureException).mockReset();
  });
  afterEach(() => {
    vi.clearAllTimers();
  });

  it("requests a code sign-in only (shouldCreateUser:false) and reveals the code field", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    await waitFor(() =>
      expect(signInWithOtp).toHaveBeenCalledWith({
        email: "member@camp.org",
        options: { shouldCreateUser: false },
      }),
    );
    expect(await screen.findByLabelText("Sign-in code")).toBeInTheDocument();
  });

  it("verifies the 8-digit code with type 'email' and redirects to completePath", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    verifyOtp.mockResolvedValue({ error: null });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    const code = await screen.findByLabelText("Sign-in code");
    fireEvent.change(code, { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    await waitFor(() =>
      expect(verifyOtp).toHaveBeenCalledWith({ email: "member@camp.org", token: "12345678", type: "email" }),
    );
    expect(push).toHaveBeenCalledWith("/complete");
  });

  it("strips non-digits from the code field", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    const code = (await screen.findByLabelText("Sign-in code")) as HTMLInputElement;
    fireEvent.change(code, { target: { value: "12-34ab56" } });
    expect(code.value).toBe("123456");
  });

  it("hides email enumeration: unknown email (otp_disabled) still advances with a generic notice", async () => {
    signInWithOtp.mockResolvedValue({ error: { code: "otp_disabled", message: "Signups not allowed for otp" } });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    expect(await screen.findByLabelText("Sign-in code")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/if an account exists/i);
  });

  it("trims surrounding whitespace from the email before requesting a code", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    render(<SupabaseAuthForm {...baseProps} />);
    fireEvent.click(screen.getByText("Email me a one-time code instead"));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "  member@camp.org  " } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    await waitFor(() =>
      expect(signInWithOtp).toHaveBeenCalledWith({
        email: "member@camp.org",
        options: { shouldCreateUser: false },
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("If an account exists for member@camp.org");
  });

  it("does not report an expired/invalid code to Sentry", async () => {
    signInWithOtp.mockResolvedValue({ error: null });
    verifyOtp.mockResolvedValue({
      error: { code: "otp_expired", status: 403, message: "Token has expired or is invalid" },
    });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    const code = await screen.findByLabelText("Sign-in code");
    fireEvent.change(code, { target: { value: "00000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify code" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/expired or is invalid/i);
    expect(captureException).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("surfaces real faults (rate limit) and stays on the email step", async () => {
    signInWithOtp.mockResolvedValue({ error: { code: "over_email_send_rate_limit", message: "Too many requests" } });
    gotoPasscode();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");
    expect(screen.queryByLabelText("Sign-in code")).not.toBeInTheDocument();
  });

  describe("with captcha required (PLAYAOS-AUTH-F)", () => {
    let previousSiteKey: string | undefined;

    beforeEach(() => {
      previousSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-site-key";
    });
    afterEach(() => {
      if (previousSiteKey === undefined) {
        delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      } else {
        process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = previousSiteKey;
      }
    });

    it("forwards the captcha token with the code request", async () => {
      signInWithOtp.mockResolvedValue({ error: null });
      gotoPasscode();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

      await waitFor(() =>
        expect(signInWithOtp).toHaveBeenCalledWith({
          email: "member@camp.org",
          options: { shouldCreateUser: false, captchaToken: "test-captcha-token" },
        }),
      );
      expect(await screen.findByLabelText("Sign-in code")).toBeInTheDocument();
    });

    it("blocks the code request until the captcha is solved", async () => {
      gotoPasscode();

      expect(screen.getByRole("button", { name: "Email me a code" })).toBeDisabled();
      const form = screen.getByLabelText("Email").closest("form");
      if (!form) throw new Error("passcode form not found");
      fireEvent.submit(form);

      // The guard in requestPasscode ran and refused: its error shows and no request went out.
      expect(await screen.findByRole("alert")).toHaveTextContent("Please complete the captcha and try again.");
      expect(signInWithOtp).not.toHaveBeenCalled();
    });

    it("needs a fresh token to resend: the first one is single-use", async () => {
      signInWithOtp.mockResolvedValue({ error: null });
      gotoPasscode();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
      await screen.findByLabelText("Sign-in code");

      expect(screen.getByRole("button", { name: "Resend code" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      fireEvent.click(screen.getByRole("button", { name: "Resend code" }));

      await waitFor(() => expect(signInWithOtp).toHaveBeenCalledTimes(2));
      expect(signInWithOtp).toHaveBeenLastCalledWith({
        email: "member@camp.org",
        options: { shouldCreateUser: false, captchaToken: "test-captcha-token" },
      });
    });

    it("reports a thrown code request, ends submitting and clears the used token", async () => {
      signInWithOtp.mockRejectedValue(new Error("network down"));
      gotoPasscode();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't send a sign-in code.");
      expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { area: "auth", flow: "passcode-request" },
      });
      // Submitting ended (no spinner) and the single-use token is gone, so a retry needs a new one.
      const submit = screen.getByRole("button", { name: "Email me a code" });
      expect(submit.querySelector(".loading")).toBeNull();
      expect(submit).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      expect(submit).toBeEnabled();
    });

    it("clears the used token when the request fails, so a retry needs a new one", async () => {
      signInWithOtp.mockResolvedValue({ error: { code: "captcha_failed", message: "Captcha verification failed" } });
      gotoPasscode();
      fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
      fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("Captcha verification failed");
      expect(screen.getByRole("button", { name: "Email me a code" })).toBeDisabled();
    });
  });
});

describe("SupabaseAuthForm OAuth verifier diagnostic", () => {
  const realLocation = window.location;
  const assign = vi.fn();

  beforeEach(() => {
    signInWithOAuth.mockReset();
    vi.mocked(captureMessage).mockReset();
    vi.mocked(addBreadcrumb).mockClear();
    vi.mocked(flush).mockClear();
    vi.mocked(captureException).mockReset();
    assign.mockReset();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://auth.test", search: "", href: "https://auth.test/", assign },
    });
    for (const entry of document.cookie.split(";")) {
      const name = entry.split("=")[0]?.trim();
      // biome-ignore lint/suspicious/noDocumentCookie: test-only cookie reset
      if (name) document.cookie = `${name}=;max-age=0;path=/`;
    }
  });

  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  });

  it("records a successful verifier check as a breadcrumb without creating an issue", async () => {
    // biome-ignore lint/suspicious/noDocumentCookie: test-only verifier cookie
    document.cookie = "sb-proj-auth-token-code-verifier=secret";
    signInWithOAuth.mockResolvedValue({ data: { url: "https://provider.example/authorize" }, error: null });

    render(<SupabaseAuthForm {...baseProps} googleEnabled />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() =>
      expect(signInWithOAuth).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "google",
          options: expect.objectContaining({ skipBrowserRedirect: true }),
        }),
      ),
    );
    await waitFor(() =>
      expect(addBreadcrumb).toHaveBeenCalledWith(
        expect.objectContaining({ category: "auth", data: expect.objectContaining({ hasVerifierCookie: true }) }),
      ),
    );
    expect(captureMessage).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(addBreadcrumb).mock.calls)).not.toContain("secret");
    expect(assign).toHaveBeenCalledWith("https://provider.example/authorize");
  });

  it("keeps a missing-verifier warning visible and flushes it before redirecting", async () => {
    signInWithOAuth.mockResolvedValue({ data: { url: "https://provider.example/authorize" }, error: null });
    render(<SupabaseAuthForm {...baseProps} googleEnabled />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(captureMessage).toHaveBeenCalledWith(
      "oauth sign-in: pkce verifier write check",
      expect.objectContaining({ level: "warning", extra: { authCookieCount: 0, hasVerifierCookie: false } }),
    );
    expect(flush).toHaveBeenCalledWith(2000);
    expect(vi.mocked(flush).mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0]);
  });

  it("reports and surfaces an error when signInWithOAuth returns no redirect URL", async () => {
    signInWithOAuth.mockResolvedValue({ data: { url: null }, error: null });

    render(<SupabaseAuthForm {...baseProps} googleEnabled />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not start sign-in/i);
    expect(captureException).toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("SupabaseAuthForm password sign-in", () => {
  const previousSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  beforeEach(() => {
    signInWithPassword.mockReset();
    push.mockReset();
    vi.mocked(captureException).mockReset();
    vi.mocked(captureMessage).mockReset();
    vi.mocked(addBreadcrumb).mockClear();
    vi.mocked(flush).mockClear();
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });

  afterEach(() => {
    if (previousSiteKey === undefined) {
      delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    } else {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = previousSiteKey;
    }
  });

  function fillPasswordForm(email = "member@camp.org", password = "password12") {
    render(<SupabaseAuthForm {...baseProps} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  }

  it("forwards captchaToken when the widget has solved", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-site-key";
    signInWithPassword.mockResolvedValue({ error: null });
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(signInWithPassword).toHaveBeenCalledWith({
        email: "member@camp.org",
        password: "password12",
        options: { captchaToken: "test-captcha-token" },
      }),
    );
    expect(push).toHaveBeenCalledWith("/complete");
  });

  it("omits captcha options when no site key is configured", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(signInWithPassword).toHaveBeenCalledWith({
        email: "member@camp.org",
        password: "password12",
        options: undefined,
      }),
    );
  });

  it("warns instead of paging Sentry on invalid credentials, without logging email", async () => {
    signInWithPassword.mockResolvedValue({
      error: { code: "invalid_credentials", message: "Invalid login credentials", status: 400 },
    });
    fillPasswordForm("attacker@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid email or password/i);
    expect(captureException).not.toHaveBeenCalled();
    expect(captureMessage).toHaveBeenCalledWith(
      "password sign-in rejected (expected)",
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({ code: "invalid_credentials" }),
      }),
    );
    const messageCall = vi.mocked(captureMessage).mock.calls[0];
    expect(JSON.stringify(messageCall)).not.toContain("attacker@example.com");
  });

  it("pages Sentry for unexpected password failures", async () => {
    const unexpected = { code: "unexpected_failure", message: "database is on fire", status: 500 };
    signInWithPassword.mockResolvedValue({ error: unexpected });
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/database is on fire/i);
    expect(captureException).toHaveBeenCalledWith(unexpected, {
      tags: { area: "auth", flow: "password-sign-in" },
    });
  });

  it("blocks password sign-in when captcha is required but unsolved", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-site-key";
    fillPasswordForm();

    const signInButton = screen.getByRole("button", { name: "Sign in" });
    expect(signInButton).toBeDisabled();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("warns instead of paging Sentry on captcha rejection", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-site-key";
    signInWithPassword.mockResolvedValue({
      error: { code: "captcha_failed", message: "Captcha verification failed", status: 400 },
    });
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: "Solve captcha" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/captcha verification failed/i);
    expect(captureException).not.toHaveBeenCalled();
    expect(captureMessage).toHaveBeenCalledWith(
      "password sign-in rejected (expected)",
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({ code: "captcha_failed" }),
      }),
    );
  });

  it("surfaces rate limits without paging Sentry", async () => {
    signInWithPassword.mockResolvedValue({
      error: { code: "over_request_rate_limit", message: "Too many requests", status: 429 },
    });
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/too many attempts/i);
    expect(captureException).not.toHaveBeenCalled();
    expect(captureMessage).toHaveBeenCalledWith(
      "password sign-in rejected (expected)",
      expect.objectContaining({
        tags: expect.objectContaining({ code: "over_request_rate_limit" }),
      }),
    );
  });
});

describe("SupabaseAuthForm sign-up", () => {
  beforeEach(() => {
    signUp.mockReset();
    vi.mocked(captureException).mockReset();
    vi.mocked(captureMessage).mockReset();
    vi.mocked(addBreadcrumb).mockClear();
    vi.mocked(flush).mockClear();
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });

  it("warns instead of paging Sentry on a weak or reused password", async () => {
    signUp.mockResolvedValue({
      data: { session: null },
      error: { code: "weak_password", message: "Password is known to be weak and easy to guess", status: 422 },
    });
    render(<SupabaseAuthForm {...baseProps} defaultView="sign-up" />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@camp.org" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password12" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/known to be weak/i);
    expect(captureException).not.toHaveBeenCalled();
    expect(captureMessage).toHaveBeenCalledWith(
      "sign-up rejected (expected)",
      expect.objectContaining({
        level: "warning",
        tags: expect.objectContaining({ area: "auth", flow: "sign-up", code: "weak_password" }),
      }),
    );
  });
});
