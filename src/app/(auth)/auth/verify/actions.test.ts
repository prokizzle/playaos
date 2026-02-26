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
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

// Mock Supabase client
const mockVerifyOtp = vi.fn();
const mockGetUser = vi.fn();
const mockSignInWithOtp = vi.fn();
const mockProfileSelect = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        verifyOtp: mockVerifyOtp,
        getUser: mockGetUser,
        signInWithOtp: mockSignInWithOtp,
      },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            single: mockProfileSelect,
          })),
        })),
      })),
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

  it("returns redirectTo /apply for user with no profile", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockProfileSelect.mockResolvedValue({ data: null, error: { code: "PGRST116" } });

    const result = await verifyLoginOtp("new@example.com", "123456");

    expect(result).toEqual({ redirectTo: "/apply" });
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
      },
    });
    expect(result).toEqual({ success: true });
  });

  it("returns Supabase error on failure", async () => {
    mockSignInWithOtp.mockResolvedValue({ error: { message: "Rate limit exceeded" } });

    const result = await resendOtp("test@example.com");

    expect(result).toEqual({ error: "Rate limit exceeded" });
  });
});
