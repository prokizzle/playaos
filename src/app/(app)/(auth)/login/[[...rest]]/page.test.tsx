import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() => vi.fn());
const mockGetRequestOrg = vi.hoisted(() => vi.fn());
const mockGetSignedInAuthRedirect = vi.hoisted(() => vi.fn());
const mockRedirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
);

vi.mock("@/lib/auth/platform", () => ({
  getPlatformUser: mockGetPlatformUser,
}));

vi.mock("@/lib/auth/fast-path", () => ({
  getSignedInAuthRedirect: mockGetSignedInAuthRedirect,
}));

vi.mock("@/lib/org-context.server", () => ({
  getRequestOrg: mockGetRequestOrg,
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("@/lib/auth/flags", () => ({
  authAppUrl: "https://auth.playaos.app",
}));

import LoginPage from "./page";

describe("LoginPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSignedInAuthRedirect.mockResolvedValue(null);
  });

  it("renders the deactivated-account message instead of redirecting", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "supabase-user-1" });
    mockGetRequestOrg.mockResolvedValue({ slug: "waffles" });

    render(await LoginPage({ searchParams: Promise.resolve({ error: "account_deactivated" }) }));

    expect(screen.getByRole("heading", { name: "Account deactivated" })).toBeInTheDocument();
    expect(screen.getByText(/Your account has been deactivated/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign Out" })).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockGetPlatformUser).not.toHaveBeenCalled();
    expect(mockGetRequestOrg).not.toHaveBeenCalled();
  });

  it("renders the deactivated-account message when duplicate error params include account_deactivated", async () => {
    render(await LoginPage({ searchParams: Promise.resolve({ error: ["auth_failed", "account_deactivated"] }) }));

    expect(screen.getByRole("heading", { name: "Account deactivated" })).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockGetPlatformUser).not.toHaveBeenCalled();
    expect(mockGetRequestOrg).not.toHaveBeenCalled();
  });

  it("falls through to the auth app redirect for other errors", async () => {
    mockGetPlatformUser.mockResolvedValue(null);
    mockGetRequestOrg.mockResolvedValue({ slug: "waffles" });

    await expect(LoginPage({ searchParams: Promise.resolve({ error: "auth_failed" }) })).rejects.toThrow(
      "NEXT_REDIRECT",
    );

    expect(mockRedirect).toHaveBeenCalledWith("https://auth.playaos.app/c/waffles/login?return_to=%2F");
  });

  it("redirects a signed-in portal member to a member-safe landing page", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "supabase-user-1" });
    mockGetRequestOrg.mockResolvedValue({ id: "org-1", slug: "waffles" });
    mockGetSignedInAuthRedirect.mockResolvedValue("/member/dashboard");

    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith("/member/dashboard");
  });

  it("redirects a signed-in portal admin to the admin dashboard", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "supabase-user-1" });
    mockGetRequestOrg.mockResolvedValue({ id: "org-1", slug: "waffles" });
    mockGetSignedInAuthRedirect.mockResolvedValue("/admin/dashboard");

    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith("/admin/dashboard");
  });
});
