import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
  useAuth: vi.fn(),
  useSignIn: vi.fn(),
  useSignUp: () => ({ signUp: null, errors: undefined, fetchStatus: "idle" }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@playaos/auth-ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playaos/auth-ui")>();
  return {
    ...actual,
    useEmailPasswordSignIn: vi.fn(),
    useForgotPassword: vi.fn(),
  };
});

import { useAuth, useSignIn } from "@clerk/nextjs";
import { useEmailPasswordSignIn, useForgotPassword } from "@playaos/auth-ui";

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

describe("PlatformLoginForm — forgot password flow", () => {
  it("shows step 1 (request reset) when Forgot password? is clicked", () => {
    render(<PlatformLoginForm {...noOAuthProps} />);
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(screen.getByText("Reset your password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset code" })).toBeInTheDocument();
  });
});
