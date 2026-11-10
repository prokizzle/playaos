import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import type { ApplySignupBlok } from "@/lib/storyblok/apply-signup";

// Stub TurnstileWidget — we test it separately. Here we just want a marker
// so we can assert the form passes the right callbacks.
vi.mock("@/components/turnstile-widget", () => ({
  TurnstileWidget: ({ onVerify }: { onVerify: (t: string) => void }) => (
    <button type="button" data-testid="turnstile-stub" onClick={() => onVerify("test-token")}>
      solve captcha
    </button>
  ),
}));

import { SignupEmailForm, type SignupEmailFormActions } from "./signup-email-form";

const blok: ApplySignupBlok = { _uid: "x", component: "apply_signup" };

let mockSendMagicLink: Mock<SignupEmailFormActions["sendMagicLink"]>;
let actions: SignupEmailFormActions;

function fillFormFields() {
  fireEvent.change(screen.getByPlaceholderText("Jane"), { target: { value: "Jane" } });
  fireEvent.change(screen.getByPlaceholderText("Smith"), { target: { value: "Doe" } });
  fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: "jane@example.com" } });
}

function submitForm() {
  const form = screen.getByRole("button", { name: /continue with email/i }).closest("form");
  if (!form) throw new Error("Expected submit button to be inside a form");
  fireEvent.submit(form);
}

describe("SignupEmailForm", () => {
  beforeEach(() => {
    mockSendMagicLink = vi.fn<SignupEmailFormActions["sendMagicLink"]>();
    actions = { sendMagicLink: mockSendMagicLink };
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
  afterEach(() => {
    cleanup();
  });

  it("renders the form fields and submit button on initial render", () => {
    render(<SignupEmailForm blok={blok} actions={actions} />);

    expect(screen.getByPlaceholderText("Jane")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Smith")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue with email/i })).toBeInTheDocument();
  });

  it("disables submit when required fields are empty (no captcha env, fields drive disable)", () => {
    render(<SignupEmailForm blok={blok} actions={actions} />);
    expect(screen.getByRole("button", { name: /continue with email/i })).toBeDisabled();
  });

  it("submits and shows the success state, including the cooldown text", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    render(<SignupEmailForm blok={blok} actions={actions} />);

    fillFormFields();
    submitForm();

    await waitFor(() =>
      expect(mockSendMagicLink).toHaveBeenCalledWith("jane@example.com", false, "Jane", "Doe", undefined),
    );
    // Success view renders, with countdown on the "Try again" link.
    expect(await screen.findByText(/we sent a magic link to jane@example.com/i)).toBeInTheDocument();
    expect(screen.getByText(/Try again in/)).toBeInTheDocument();
  });

  it("shows the rate-limit error message and renders a countdown after a 429", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Too many magic link requests. Please wait about a minute, then try again.",
      errorCode: "rate_limited",
    });
    render(<SignupEmailForm blok={blok} actions={actions} />);

    fillFormFields();
    submitForm();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please wait 15 seconds before requesting another sign-in link.",
    );
    // Submit button now becomes a "Try again in Xs" countdown.
    expect(await screen.findByRole("button", { name: /try again in/i })).toBeDisabled();
  });

  it("shows the generic error message for non-rate-limit failures", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Failed to send magic link. Please try again.",
      errorCode: "unknown",
    });
    render(<SignupEmailForm blok={blok} actions={actions} />);

    fillFormFields();
    submitForm();

    expect(await screen.findByRole("alert")).toHaveTextContent(/failed to send magic link/i);
    // No countdown — submit button reverts to its normal label after isLoading clears.
    await waitFor(() => expect(screen.getByRole("button", { name: /continue with email/i })).not.toBeDisabled());
  });

  it("forwards the captcha token to sendMagicLink when Turnstile fires onVerify", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    render(<SignupEmailForm blok={blok} actions={actions} />);

    // Solve captcha (the stub calls onVerify with "test-token")
    fireEvent.click(screen.getByTestId("turnstile-stub"));
    fillFormFields();
    submitForm();

    await waitFor(() =>
      expect(mockSendMagicLink).toHaveBeenCalledWith("jane@example.com", false, "Jane", "Doe", "test-token"),
    );
  });

  it("blocks submit when captcha is required (env set) but no token has arrived", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "key";
    render(<SignupEmailForm blok={blok} actions={actions} />);

    fillFormFields();
    expect(screen.getByRole("button", { name: /continue with email/i })).toBeDisabled();
  });
});
