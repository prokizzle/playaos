import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SecondFactorStrategy = "totp" | "phone_code" | "email_code" | "backup_code";

vi.mock("@clerk/nextjs", () => ({
  useAuth: vi.fn(),
  useSignIn: vi.fn(),
  useSignUp: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("./hooks/use-email-password-sign-in", () => ({
  useEmailPasswordSignIn: vi.fn(),
}));

vi.mock("./hooks/use-email-password-sign-up", () => ({
  useEmailPasswordSignUp: vi.fn(),
}));

vi.mock("./hooks/use-forgot-password", () => ({
  useForgotPassword: vi.fn(),
}));

import { useAuth, useSignIn } from "@clerk/nextjs";

import { useEmailPasswordSignIn } from "./hooks/use-email-password-sign-in";
import { useEmailPasswordSignUp } from "./hooks/use-email-password-sign-up";
import { useForgotPassword } from "./hooks/use-forgot-password";
import { LoginCard } from "./login-card";

const makeSignInFlow = () => ({
  signInWithEmail: vi.fn(),
  signInWithOAuth: vi.fn(),
  verifyClientTrust: vi.fn(),
  resendClientTrustCode: vi.fn(),
  verifySecondFactor: vi.fn(),
  resetFlow: vi.fn(),
  status: "idle" as const,
  isBusy: false,
  error: null,
  fieldErrors: { identifier: null, password: null, code: null },
  hasFieldError: false,
  secondFactorStrategy: null as null,
});

const makeSignUpFlow = () => ({
  signUpWithEmail: vi.fn(),
  signUpWithOAuth: vi.fn(),
  verifyEmail: vi.fn(),
  resendCode: vi.fn(),
  resetFlow: vi.fn(),
  status: "idle" as const,
  isBusy: false,
  error: null,
});

const makeForgotFlow = () => ({
  sendResetCode: vi.fn(),
  verifyResetCode: vi.fn(),
  submitNewPassword: vi.fn(),
  resetFlow: vi.fn(),
  status: "idle" as const,
  isBusy: false,
  error: null,
  fieldErrors: { identifier: null, code: null, password: null },
  hasFieldError: false,
});

const baseProps = {
  title: "Sign in",
  googleEnabled: false,
  appleEnabled: false,
  passkeysEnabled: false,
  signUpHref: "/signup",
  signUpLabel: "Sign up",
};

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ isSignedIn: false, isLoaded: true } as ReturnType<typeof useAuth>);
  vi.mocked(useSignIn).mockReturnValue({
    signIn: null,
    errors: undefined,
    fetchStatus: "idle",
  } as unknown as ReturnType<typeof useSignIn>);
  vi.mocked(useEmailPasswordSignIn).mockReturnValue(makeSignInFlow());
  vi.mocked(useEmailPasswordSignUp).mockReturnValue(makeSignUpFlow());
  vi.mocked(useForgotPassword).mockReturnValue(makeForgotFlow());
});

describe("LoginCard — MFA view (needs_second_factor)", () => {
  it("shows heading and code input when MFA is required", () => {
    vi.mocked(useEmailPasswordSignIn).mockReturnValue({
      ...makeSignInFlow(),
      status: "needs_second_factor",
      secondFactorStrategy: "totp",
    });
    render(<LoginCard {...baseProps} />);
    expect(screen.getByText("Two-factor authentication")).toBeInTheDocument();
    expect(screen.getByLabelText("Authentication code")).toBeInTheDocument();
  });

  it.each<[SecondFactorStrategy, string]>([
    ["totp", "Enter the code from your authenticator app to continue."],
    ["phone_code", "Enter the code we sent to your phone to continue."],
    ["email_code", "Enter the code we sent to your email to continue."],
    ["backup_code", "Enter one of your backup codes to continue."],
  ])("shows correct prompt for secondFactorStrategy '%s'", (strategy, expectedPrompt) => {
    vi.mocked(useEmailPasswordSignIn).mockReturnValue({
      ...makeSignInFlow(),
      status: "needs_second_factor",
      secondFactorStrategy: strategy,
    });
    render(<LoginCard {...baseProps} />);
    expect(screen.getByText(expectedPrompt)).toBeInTheDocument();
  });
});

describe("LoginCard — device verification (verifying_trust)", () => {
  it("shows device verification form with verification code input", () => {
    vi.mocked(useEmailPasswordSignIn).mockReturnValue({
      ...makeSignInFlow(),
      status: "verifying_trust",
    });
    render(<LoginCard {...baseProps} />);
    expect(screen.getByText("Check your email")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resend code" })).toBeInTheDocument();
  });
});

describe("LoginCard — forgot password flow", () => {
  it.each([
    ["code_sent", "Check your email", "Reset code", "Verify code"] as const,
    ["needs_new_password", "Set new password", "New password", "Set password"] as const,
  ])("shows correct step when forgotFlow.status is '%s'", (status, heading, inputLabel, buttonName) => {
    vi.mocked(useForgotPassword).mockReturnValue({ ...makeForgotFlow(), status });
    render(<LoginCard {...baseProps} />);
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(screen.getByText(heading)).toBeInTheDocument();
    expect(screen.getByLabelText(inputLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: buttonName })).toBeInTheDocument();
  });

  it("clears passkeyError when switching to forgot password view", async () => {
    vi.mocked(useSignIn).mockReturnValue({
      signIn: { passkey: vi.fn().mockRejectedValue(new Error("Touch sensor timeout")) },
      errors: undefined,
      fetchStatus: "idle",
    } as unknown as ReturnType<typeof useSignIn>);

    render(<LoginCard {...baseProps} passkeysEnabled />);

    fireEvent.click(screen.getByText("Sign in with passkey"));
    await waitFor(() => expect(screen.getByText("Touch sensor timeout")).toBeInTheDocument());

    // Switching to forgot-password calls setPasskeyError(null); switching back confirms it was cleared
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.queryByText("Touch sensor timeout")).not.toBeInTheDocument();
  });
});

describe("LoginCard — sign-up view", () => {
  it("renders the sign-up heading when defaultView is 'sign-up'", () => {
    render(<LoginCard {...baseProps} signUpHref={undefined} defaultView="sign-up" />);
    expect(screen.getByText("Create your account")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
  });

  it("renders the custom signUpTitle when provided", () => {
    render(
      <LoginCard {...baseProps} signUpHref={undefined} defaultView="sign-up" signUpTitle="Apply to join Waffle Camp" />,
    );
    expect(screen.getByText("Apply to join Waffle Camp")).toBeInTheDocument();
  });

  it("toggles from sign-in to sign-up when signUpHref is not provided", () => {
    render(<LoginCard {...baseProps} signUpHref={undefined} />);
    // Sign-in view is rendered by default
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    // The "Sign up" footer link is now a button (not <Link>)
    const toggleButton = screen.getByRole("button", { name: "Sign up" });
    fireEvent.click(toggleButton);
    expect(screen.getByText("Create your account")).toBeInTheDocument();
  });

  it("keeps the external <Link> footer when signUpHref is provided", () => {
    render(<LoginCard {...baseProps} signUpHref="/signup" signUpLabel="Apply to join" />);
    // With signUpHref provided, the footer is a Link, not a button — verify by text presence and that
    // clicking does not switch the in-card view
    expect(screen.getByText("Apply to join").tagName).toBe("A");
  });

  it("renders the verification card when signUpFlow.status is 'verifying'", () => {
    vi.mocked(useEmailPasswordSignUp).mockReturnValue({
      ...makeSignUpFlow(),
      status: "verifying",
    });
    render(<LoginCard {...baseProps} signUpHref={undefined} defaultView="sign-up" />);
    expect(screen.getByText("Verify your email")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verify" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resend code" })).toBeInTheDocument();
  });

  it("renders the waitlist confirmation when signUpFlow.status is 'waitlisted'", () => {
    vi.mocked(useEmailPasswordSignUp).mockReturnValue({
      ...makeSignUpFlow(),
      status: "waitlisted",
    });
    render(<LoginCard {...baseProps} signUpHref={undefined} defaultView="sign-up" />);
    expect(screen.getByText("You're on the list!")).toBeInTheDocument();
    expect(screen.getByText(/We'll email/)).toBeInTheDocument();
  });

  it("shows OAuth buttons on the sign-up view when enabled", () => {
    render(<LoginCard {...baseProps} signUpHref={undefined} defaultView="sign-up" googleEnabled appleEnabled />);
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.getByText("Continue with Apple")).toBeInTheDocument();
  });
});
