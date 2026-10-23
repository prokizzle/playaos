import { beforeEach, describe, expect, it, vi } from "vitest";

// Stub environment
vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

// Mock next/navigation
vi.mock("next/navigation", () => ({}));

// Mock next/headers
const mockCookieGet = vi.fn();
const mockCookieDelete = vi.fn();
vi.mock("next/headers", () => ({
  cookies: vi.fn(() =>
    Promise.resolve({
      get: mockCookieGet,
      delete: mockCookieDelete,
    }),
  ),
}));

// Mock identifyFromDb (used by resolvePostAuthRedirect)
vi.mock("@/lib/analytics", () => ({
  identifyFromDb: vi.fn(),
  EVENTS: {},
  track: vi.fn(),
}));

// Mock logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

// Mock Supabase client
const mockVerifyOtp = vi.fn();
const mockGetUser = vi.fn();
const mockSignInWithOtp = vi.fn();
const mockProfileSelect = vi.fn();
// resolvePostAuthRedirect → resolveAuthDestination checks applications.*.maybeSingle().
const mockApplicationMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        verifyOtp: mockVerifyOtp,
        getUser: mockGetUser,
        signInWithOtp: mockSignInWithOtp,
      },
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(() => ({ maybeSingle: mockApplicationMaybeSingle })),
              })),
            })),
          };
        }
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockProfileSelect,
            })),
          })),
        };
      }),
    }),
  ),
}));

import { resendOtp, verifyLoginOtp } from "./actions";

describe("verifyLoginOtp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieGet.mockReturnValue(undefined);
  });

  it("returns error when email is empty", async () => {
    const result = await verifyLoginOtp("", "123456");
    expect(result).toEqual({ error: "Email and verification code are required" });
  });

  it("returns error when token is empty", async () => {
    const result = await verifyLoginOtp("test@example.com", "");
    expect(result).toEqual({ error: "Email and verification code are required" });
  });

  it("calls supabase.auth.verifyOtp with email type", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockProfileSelect.mockResolvedValue({ data: { role: "member", status: "active" } });

    await verifyLoginOtp("test@example.com", "123456");

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      email: "test@example.com",
      token: "123456",
      type: "email",
    });
  });

  it("returns Supabase error when verification fails", async () => {
    mockVerifyOtp.mockResolvedValue({ error: { message: "Token has expired or is invalid" } });

    const result = await verifyLoginOtp("test@example.com", "000000");

    expect(result).toEqual({ error: "Token has expired or is invalid" });
  });

  it("returns error when user is null after verification", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await verifyLoginOtp("test@example.com", "123456");

    expect(result).toEqual({ error: "Verification failed. Please try again." });
  });

  it("returns redirectTo /admin/dashboard for admin", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockProfileSelect.mockResolvedValue({ data: { role: "admin", status: "active" } });

    const result = await verifyLoginOtp("admin@example.com", "123456");

    expect(result).toEqual({ redirectTo: "/admin/dashboard" });
  });

  it("returns redirectTo /member/dashboard for active member", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockProfileSelect.mockResolvedValue({ data: { role: "member", status: "active" } });

    const result = await verifyLoginOtp("member@example.com", "123456");

    expect(result).toEqual({ redirectTo: "/member/dashboard" });
  });

  it("returns Error message from catch block when verifyOtp throws", async () => {
    mockVerifyOtp.mockRejectedValueOnce(new Error("Network error"));

    const result = await verifyLoginOtp("test@example.com", "123456");

    expect(result).toEqual({ error: "Network error" });
  });

  it("returns generic message from catch block when non-Error is thrown", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
    mockVerifyOtp.mockRejectedValueOnce("plain string" as any);

    const result = await verifyLoginOtp("test@example.com", "123456");

    expect(result).toEqual({ error: "An unexpected error occurred" });
  });

  it("diverts a login with no profile and no application to the not-registered page", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockProfileSelect.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await verifyLoginOtp("new@example.com", "123456");

    expect(result).toEqual({ redirectTo: "/auth/not-registered" });
  });
});

describe("resendOtp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when email is empty", async () => {
    const result = await resendOtp("");
    expect(result).toEqual({ error: "Email is required" });
  });

  it("calls signInWithOtp and returns success", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: null });

    const result = await resendOtp("test@example.com");

    expect(mockSignInWithOtp).toHaveBeenCalledWith({
      email: "test@example.com",
      options: {
        emailRedirectTo: "http://localhost:3000/auth/callback",
        shouldCreateUser: false,
      },
    });
    expect(result).toEqual({ success: true });
  });

  it("returns Supabase error on failure", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: { message: "Rate limit exceeded" } });

    const result = await resendOtp("test@example.com");

    expect(result).toEqual({ error: "Rate limit exceeded" });
  });

  it("returns Error message from catch block when signInWithOtp throws", async () => {
    mockSignInWithOtp.mockRejectedValueOnce(new Error("SMTP error"));

    const result = await resendOtp("test@example.com");

    expect(result).toEqual({ error: "SMTP error" });
  });

  it("returns generic message from catch block when non-Error is thrown", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
    mockSignInWithOtp.mockRejectedValueOnce("plain string" as any);

    const result = await resendOtp("test@example.com");

    expect(result).toEqual({ error: "An unexpected error occurred" });
  });
});

describe("resendOtp — NEXT_PUBLIC_APP_URL fallback (B6 arm1)", () => {
  afterEach(() => {
    // Restore the global env stub
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
  });

  it("uses https://wafflecamp.com fallback when NEXT_PUBLIC_APP_URL is empty string (arm1 of || expression)", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    mockSignInWithOtp.mockResolvedValue({ error: null });

    const result = await resendOtp("test@example.com");

    expect(result).toEqual({ success: true });
    expect(mockSignInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          emailRedirectTo: expect.stringContaining("wafflecamp.com"),
        }),
      }),
    );
  });
});
