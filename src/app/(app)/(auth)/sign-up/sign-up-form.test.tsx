import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useSignIn: () => ({ signIn: null, errors: undefined, fetchStatus: "idle" }),
  useSignUp: () => ({ signUp: null, errors: undefined, fetchStatus: "idle" }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@playaos/auth-ui", async () => {
  const actual = await vi.importActual<typeof import("@playaos/auth-ui")>("@playaos/auth-ui");
  return {
    ...actual,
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
    useEmailPasswordSignUp: () => ({
      signUpWithEmail: vi.fn(),
      signUpWithOAuth: vi.fn(),
      verifyEmail: vi.fn(),
      resendCode: vi.fn(),
      resetFlow: vi.fn(),
      status: "idle",
      error: null,
    }),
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
  };
});

import { SignUpForm } from "./sign-up-form";

describe("SignUpForm OAuth buttons", () => {
  it("shows both OAuth buttons when both providers are enabled", () => {
    render(<SignUpForm googleEnabled appleEnabled />);
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.getByText("Continue with Apple")).toBeInTheDocument();
    expect(screen.getByText("or")).toBeInTheDocument();
  });

  it("shows only Google button when only Google is enabled", () => {
    render(<SignUpForm googleEnabled appleEnabled={false} />);
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.queryByText("Continue with Apple")).not.toBeInTheDocument();
  });

  it("shows only Apple button when only Apple is enabled", () => {
    render(<SignUpForm googleEnabled={false} appleEnabled />);
    expect(screen.queryByText("Continue with Google")).not.toBeInTheDocument();
    expect(screen.getByText("Continue with Apple")).toBeInTheDocument();
  });

  it("hides all OAuth buttons and divider when neither provider is enabled", () => {
    render(<SignUpForm googleEnabled={false} appleEnabled={false} />);
    expect(screen.queryByText("Continue with Google")).not.toBeInTheDocument();
    expect(screen.queryByText("Continue with Apple")).not.toBeInTheDocument();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
  });
});
