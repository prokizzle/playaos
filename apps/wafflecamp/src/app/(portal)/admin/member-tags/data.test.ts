import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentMember: vi.fn(),
  getMemberToken: vi.fn(),
  getAdminPageData: vi.fn(),
}));

vi.mock("@/lib/playaos", () => ({
  getPlayaos: vi.fn(() => ({ tags: { getAdminPageData: mocks.getAdminPageData } })),
}));
vi.mock("@/lib/playaos/current-member", () => ({ getCurrentMember: mocks.getCurrentMember }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: mocks.getMemberToken }));

import { getAdminMemberTagsPageData } from "./data";

describe("getAdminMemberTagsPageData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentMember.mockResolvedValue({ id: "admin", role: "admin" });
    mocks.getMemberToken.mockResolvedValue("member-token");
    mocks.getAdminPageData.mockResolvedValue({ tags: [], members: [] });
  });

  it("requires an authenticated admin and delegates page data to the tags facade", async () => {
    await expect(getAdminMemberTagsPageData()).resolves.toEqual({ tags: [], members: [] });
    expect(mocks.getAdminPageData).toHaveBeenCalledOnce();
  });

  it("rejects members without an admin-level role", async () => {
    mocks.getCurrentMember.mockResolvedValue({ id: "member", role: "member" });
    await expect(getAdminMemberTagsPageData()).rejects.toThrow("Admin access required");
    expect(mocks.getAdminPageData).not.toHaveBeenCalled();
  });

  it("rejects a missing member token", async () => {
    mocks.getMemberToken.mockResolvedValue(null);
    await expect(getAdminMemberTagsPageData()).rejects.toThrow("Not authenticated");
    expect(mocks.getAdminPageData).not.toHaveBeenCalled();
  });
});
