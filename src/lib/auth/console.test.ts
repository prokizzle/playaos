import { describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() => vi.fn().mockResolvedValue({ id: "supabase-user-1" }));

vi.mock("@/lib/auth/platform", () => ({
  getPlatformUser: mockGetPlatformUser,
}));

const mockRedirect = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
);
vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

import { requireConsoleAuth } from "./console";

describe("requireConsoleAuth", () => {
  it("returns supabaseUserId when authenticated", async () => {
    const result = await requireConsoleAuth();
    expect(result).toEqual({ supabaseUserId: "supabase-user-1" });
  });

  it("redirects to /login when not authenticated", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);

    await expect(requireConsoleAuth()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });
});
