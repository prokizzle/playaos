import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "clerk-user-1" }),
}));

const mockRedirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

import { requireConsoleAuth } from "./console";

describe("requireConsoleAuth", () => {
  it("returns clerkUserId when authenticated", async () => {
    const result = await requireConsoleAuth();
    expect(result).toEqual({ clerkUserId: "clerk-user-1" });
  });

  it("redirects to /login when not authenticated", async () => {
    const { auth } = await import("@clerk/nextjs/server");
    vi.mocked(auth).mockResolvedValueOnce({ userId: null } as unknown as Awaited<ReturnType<typeof auth>>);

    await requireConsoleAuth();
    expect(mockRedirect).toHaveBeenCalledWith("/login");
  });
});
