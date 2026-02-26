import { beforeEach, describe, expect, it, vi } from "vitest";

// Stub environment
vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

// Mock next/navigation
vi.mock("next/navigation", () => ({}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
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

import { logError } from "@/lib/errors/logger";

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
        emailRedirectTo: "https://app.wafflecamp.com/auth/callback",
      },
    });

    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  });

  it("returns Supabase error when OTP fails", async () => {
    mockSignInWithOtp.mockResolvedValue({
      error: { message: "Rate limit exceeded" },
    });

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(result).toEqual({ error: "Rate limit exceeded" });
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

  it("returns generic message when OTP call throws a non-Error value", async () => {
    mockSignInWithOtp.mockRejectedValue("string error");

    const formData = new FormData();
    formData.set("email", "test@example.com");

    const result = await signInWithMagicLink(formData);

    expect(logError).toHaveBeenCalled();
    expect(result).toEqual({ error: "An unexpected error occurred" });
  });
});
