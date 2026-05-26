import { describe, expect, it, vi } from "vitest";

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

import SignUpPage from "./page";

describe("SignUpPage", () => {
  it("uses the same signed-in portal fast-path as login", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "supabase-user-1" });
    mockGetRequestOrg.mockResolvedValue({ id: "org-1", slug: "waffles" });
    mockGetSignedInAuthRedirect.mockResolvedValue("/member/dashboard");

    await expect(SignUpPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith("/member/dashboard");
  });
});
