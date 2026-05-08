import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SecondFactorStrategy = "totp" | "phone_code" | "email_code" | "backup_code";

vi.mock("@clerk/nextjs", () => ({
  useAuth: vi.fn(),
  useSignIn: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/hooks/use-email-password-sign-in", () => ({
  useEmailPasswordSignIn: vi.fn(),
}));

vi.mock("@/hooks/use-forgot-password", () => ({
  useForgotPassword: vi.fn(),
}));

import { useAuth, useSignIn } from "@clerk/nextjs";

import { useEmailPasswordSignIn } from "@/hooks/use-email-password-sign-in";
import { useForgotPassword } from "@/hooks/use-forgot-password";

import { PlatformLoginForm } from "./platform-login-form";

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

const noOAuthProps = { googleEnabled: false, appleEnabled: false, passkeysEnabled: false };

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ isSignedIn: false, isLoaded: true } as ReturnType<typeof useAuth>);
  vi.mocked(useSignIn).mockReturnValue({ signIn: null } as ReturnType<typeof useSignIn>);
  vi.mocked(useEmailPasswordSignIn).mockReturnValue(makeSignInFlow());
  vi.mocked(useForgotPassword).mockReturnValue(makeForgotFlow());
});

describe("PlatformLoginForm OAuth buttons", () => {
  it("shows both OAuth buttons when both providers are enabled", () => {
    render(<PlatformLoginForm googleEnabled appleEnabled passkeysEnabled={false} />);
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.getByText("Continue with Apple")).toBeInTheDocument();
    expect(screen.getByText("or")).toBeInTheDocument();
  });

  it("shows only Google button when only Google is enabled", () => {
    render(<PlatformLoginForm googleEnabled appleEnabled={false} passkeysEnabled={false} />);
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.queryByText("Continue with Apple")).not.toBeInTheDocument();
  });

  it("shows only Apple button when only Apple is enabled", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled passkeysEnabled={false} />);
    expect(screen.queryByText("Continue with Google")).not.toBeInTheDocument();
    expect(screen.getByText("Continue with Apple")).toBeInTheDocument();
  });

  it("hides all OAuth buttons and divider when neither provider is enabled", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled={false} />);
    expect(screen.queryByText("Continue with Google")).not.toBeInTheDocument();
    expect(screen.queryByText("Continue with Apple")).not.toBeInTheDocument();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
  });

  it("shows passkey button when passkeys are enabled", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled />);
    expect(screen.getByText("Sign in with passkey")).toBeInTheDocument();
  });

  it("hides passkey button when passkeys are disabled", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled={false} />);
    expect(screen.queryByText("Sign in with passkey")).not.toBeInTheDocument();
  });

  it("shows forgot password button", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled={false} />);
    expect(screen.getByText("Forgot password?")).toBeInTheDocument();
  });
});

describe("PlatformLoginForm — MFA view (needs_second_factor)", () => {
  it("shows heading and code input when MFA is required", () => {
    vi.mocked(useEmailPasswordSignIn).mockReturnValue({
      ...makeSignInFlow(),
      status: "needs_second_factor",
      secondFactorStrategy: "totp",
    });
    render(<PlatformLoginForm {...noOAuthProps} />);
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
    render(<PlatformLoginForm {...noOAuthProps} />);
    expect(screen.getByText(expectedPrompt)).toBeInTheDocument();
  });
});

describe("PlatformLoginForm — device verification (verifying_trust)", () => {
  it("shows device verification form with verification code input", () => {
    vi.mocked(useEmailPasswordSignIn).mockReturnValue({
      ...makeSignInFlow(),
      status: "verifying_trust",
    });
    render(<PlatformLoginForm {...noOAuthProps} />);
    expect(screen.getByText("Check your email")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification code")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resend code" })).toBeInTheDocument();
  });
});

describe("PlatformLoginForm — forgot password flow", () => {
  it("shows step 1 (request reset) when Forgot password? is clicked", () => {
    render(<PlatformLoginForm {...noOAuthProps} />);
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(screen.getByText("Reset your password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset code" })).toBeInTheDocument();
  });

  it.each([
    ["code_sent", "Check your email", "Reset code", "Verify code"] as const,
    ["needs_new_password", "Set new password", "New password", "Set password"] as const,
  ])("shows correct step when forgotFlow.status is '%s'", (status, heading, inputLabel, buttonName) => {
    vi.mocked(useForgotPassword).mockReturnValue({ ...makeForgotFlow(), status });
    render(<PlatformLoginForm {...noOAuthProps} />);
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(screen.getByText(heading)).toBeInTheDocument();
    expect(screen.getByLabelText(inputLabel)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: buttonName })).toBeInTheDocument();
  });

  it("clears passkeyError when switching to forgot password view", async () => {
    vi.mocked(useSignIn).mockReturnValue({
      signIn: { passkey: vi.fn().mockRejectedValue(new Error("Touch sensor timeout")) },
    } as ReturnType<typeof useSignIn>);

    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled />);

    fireEvent.click(screen.getByText("Sign in with passkey"));
    await waitFor(() => expect(screen.getByText("Touch sensor timeout")).toBeInTheDocument());

    // Switching to forgot-password calls setPasskeyError(null); switching back confirms it was cleared
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.queryByText("Touch sensor timeout")).not.toBeInTheDocument();
  });
});
