import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockFindFirst } = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockFindFirst: vi.fn(),
}));

vi.mock("./context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: { findFirst: mockFindFirst },
    },
  },
}));

import { hasAdminRole } from "./roles";

describe("hasAdminRole", () => {
  beforeEach(() => {
    mockRequireOrgContext.mockReset();
    mockFindFirst.mockReset();
  });

  it("checks admin sub-roles by profile id for Supabase-authenticated contexts", async () => {
    mockRequireOrgContext.mockResolvedValue({
      orgId: "org-1",
      profileId: "profile-1",
      userId: "profile-1",
      clerkUserId: "",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
      role: "member",
    });
    mockFindFirst.mockResolvedValue({
      role: "member",
      adminRoles: ["finance"],
      isDeveloper: false,
    });

    await expect(hasAdminRole("finance")).resolves.toBe(true);
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });
});
