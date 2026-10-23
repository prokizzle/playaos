import { createElement, type ImgHTMLAttributes } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ForgotPasswordPage from "./page";

const { mockForgotPassword } = vi.hoisted(() => ({
  mockForgotPassword: vi.fn(),
}));

vi.mock("@/app/(auth)/login/password-actions", () => ({
  forgotPassword: mockForgotPassword,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("next/image", () => ({
  default: (props: ImgHTMLAttributes<HTMLImageElement>) => createElement("img", props),
}));

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockForgotPassword.mockReset();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it("starts the retry countdown from submit time after the page has been open for a while", async () => {
    mockForgotPassword.mockResolvedValue({ error: "Unable to send reset link." });

    render(<ForgotPasswordPage />);

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "member@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to send reset link.");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again in 15s" })).toBeDisabled();
    });
  });

  it("keeps the retry countdown active after navigating back to the page", async () => {
    mockForgotPassword.mockResolvedValue({});

    const { unmount } = render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "member@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Check your email for a password reset link.");

    unmount();
    render(<ForgotPasswordPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again in 15s" })).toBeDisabled();
    });
    expect(mockForgotPassword).toHaveBeenCalledTimes(1);
  });
});
