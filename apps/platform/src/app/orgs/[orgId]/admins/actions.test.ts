import { beforeEach, describe, expect, it, vi } from "vitest";

const { requirePlatformUser, requireOrgAccess, changeAdminRole, removeAdmin } = vi.hoisted(() => ({
  requirePlatformUser: vi.fn(),
  requireOrgAccess: vi.fn(),
  changeAdminRole: vi.fn(),
  removeAdmin: vi.fn(),
}));

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("@/lib/auth-app-client", () => ({ inviteAuthAppUser: vi.fn() }));
vi.mock("./data", () => ({ changeAdminRole, removeAdmin }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { changeAdminRoleAction, removeAdminAction } from "./actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
});

describe("changeAdminRoleAction", () => {
  it("passes orgId + caller id to the data lib and returns success", async () => {
    changeAdminRole.mockResolvedValue(undefined);
    const result = await changeAdminRoleAction(ORG, "p2", "admin");
    expect(changeAdminRole).toHaveBeenCalledWith(ORG, "caller-supa", "p2", "admin");
    expect(result).toEqual({ success: true });
  });

  it("returns the error message when the data lib throws (e.g. last super admin)", async () => {
    changeAdminRole.mockRejectedValue(new Error("Cannot remove or demote the last super admin of this organization"));
    const result = await changeAdminRoleAction(ORG, "p2", "member");
    expect(result).toEqual({
      success: false,
      error: "Cannot remove or demote the last super admin of this organization",
    });
  });
});

describe("removeAdminAction", () => {
  it("delegates to removeAdmin with orgId + caller id", async () => {
    removeAdmin.mockResolvedValue(undefined);
    const result = await removeAdminAction(ORG, "p3");
    expect(removeAdmin).toHaveBeenCalledWith(ORG, "caller-supa", "p3");
    expect(result).toEqual({ success: true });
  });
});
