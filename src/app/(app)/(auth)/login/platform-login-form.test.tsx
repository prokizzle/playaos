import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useSignIn: () => ({ signIn: null, errors: {}, fetchStatus: "idle" }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/hooks/use-email-password-sign-in", () => ({
  useEmailPasswordSignIn: () => ({
    signInWithEmail: vi.fn(),
    signInWithOAuth: vi.fn(),
    verifyClientTrust: vi.fn(),
    resendClientTrustCode: vi.fn(),
    verifySecondFactor: vi.fn(),
    resetFlow: vi.fn(),
    status: "idle",
    isBusy: false,
    error: null,
    fieldErrors: { identifier: null, password: null, code: null },
    hasFieldError: false,
    secondFactorStrategy: null,
  }),
}));

vi.mock("@/hooks/use-forgot-password", () => ({
  useForgotPassword: () => ({
    sendResetCode: vi.fn(),
    verifyResetCode: vi.fn(),
    submitNewPassword: vi.fn(),
    resetFlow: vi.fn(),
    status: "idle",
    isBusy: false,
    error: null,
    fieldErrors: { identifier: null, code: null, password: null },
    hasFieldError: false,
  }),
}));

import { PlatformLoginForm } from "./platform-login-form";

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

  it("shows forgot password link", () => {
    render(<PlatformLoginForm googleEnabled={false} appleEnabled={false} passkeysEnabled={false} />);
    expect(screen.getByText("Forgot password?")).toBeInTheDocument();
  });
});
