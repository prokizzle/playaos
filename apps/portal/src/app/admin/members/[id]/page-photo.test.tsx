import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminMemberPhotoUploadProps } from "./admin-member-photo-upload";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  context: vi.fn(),
  history: vi.fn(),
  photo: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@/app/member/profile/actions", () => ({ getReferrerById: vi.fn().mockResolvedValue(null) }));
vi.mock("../actions", () => ({
  getProfileById: mocks.profile,
  getProfileEditHistory: mocks.history,
  updateAdminRoles: vi.fn(),
  updateProfileFull: vi.fn(),
  updateProfileRole: vi.fn(),
  updateProfileStatus: vi.fn(),
}));
vi.mock("./photo-actions", () => ({ createAdminMemberPhotoUpload: mocks.create, saveAdminMemberPhoto: mocks.save }));
vi.mock("./admin-member-photo-upload", () => ({ AdminMemberPhotoUpload: mocks.photo }));
vi.mock("./admin-profile-editor", () => ({ AdminProfileEditor: () => null }));
vi.mock("./admin-member-bike-panel", () => ({ AdminMemberBikePanel: () => null }));
vi.mock("./admin-member-shelter-panel", () => ({ AdminMemberShelterPanel: () => null }));
vi.mock("./member-add-ons-panel", () => ({ MemberAddOnsPanel: () => null }));
vi.mock("./profile-edit-history", () => ({ ProfileEditHistory: () => null }));
vi.mock("../member-status", () => ({ RoleBadge: () => null, StatusBadge: () => null }));

import AdminMemberDetailPage from "./page";

const memberId = "11111111-1111-4111-8111-111111111111";
const actorId = "22222222-2222-4222-8222-222222222222";
const profile = {
  id: memberId,
  name: "Target Member",
  email: null,
  role: "member",
  status: "active",
  profilePhotoPath: "https://storage.test/current.jpg",
};
const params = { params: Promise.resolve({ id: memberId }) };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.profile.mockResolvedValue(profile);
  mocks.history.mockResolvedValue([]);
  mocks.context.mockResolvedValue({ orgId: "camp", profileId: actorId, role: "admin" });
  mocks.photo.mockReturnValue(null);
  mocks.create.mockResolvedValue({
    success: true,
    data: { uploadUrl: "https://storage.test/upload", key: `${memberId}/new.jpg` },
  });
  mocks.save.mockResolvedValue({ success: true, data: { url: "https://storage.test/new.jpg" } });
});
afterEach(cleanup);

describe("admin member photo action binding", () => {
  it.each(["admin", "super_admin"])("binds the resolved member, not the acting %s", async (role) => {
    mocks.context.mockResolvedValue({ orgId: "camp", profileId: actorId, role });
    render(await AdminMemberDetailPage(params));
    const props = mocks.photo.mock.calls[0]?.[0] as AdminMemberPhotoUploadProps;
    expect(props).toMatchObject({ memberId, currentPhotoUrl: profile.profilePhotoPath, name: profile.name });
    await props.actions.createUpload("image/png");
    await props.actions.savePhoto(`${memberId}/new.png`);
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(memberId, "image/png");
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(memberId, `${memberId}/new.png`);
  });

  it.each(["member", "applicant", null])(
    "does not expose photo writes for a scoped/non-admin role %s",
    async (role) => {
      mocks.context.mockResolvedValue({
        orgId: "camp",
        profileId: actorId,
        role,
        adminRoles: ["finance"],
        isDeveloper: true,
      });
      render(await AdminMemberDetailPage(params));
      expect(mocks.photo).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    },
  );

  it("keeps a missing target as not found", async () => {
    mocks.profile.mockResolvedValue(null);
    await expect(AdminMemberDetailPage(params)).rejects.toThrow("NOT_FOUND");
    expect(mocks.photo).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
