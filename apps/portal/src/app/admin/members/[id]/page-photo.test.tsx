import { useEffect } from "react";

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
  scope: vi.fn(),
  rendered: vi.fn(),
  bikePanel: vi.fn(),
  shelterPanel: vi.fn(),
  addOnsPanel: vi.fn(),
  editor: vi.fn(),
  updateFull: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.context,
  requireAdminContext: mocks.context,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mocks.scope,
  resolveRenderedEventScope: mocks.rendered,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/app/member/profile/actions", () => ({ getReferrerById: vi.fn().mockResolvedValue(null) }));
vi.mock("../actions", () => ({
  getProfileById: mocks.profile,
  getProfileEditHistory: mocks.history,
  updateAdminRoles: vi.fn(),
  updateProfileFull: mocks.updateFull,
  updateProfileRole: vi.fn(),
  updateProfileStatus: vi.fn(),
}));
vi.mock("./photo-actions", () => ({ createAdminMemberPhotoUpload: mocks.create, saveAdminMemberPhoto: mocks.save }));
vi.mock("./admin-member-photo-upload", () => ({ AdminMemberPhotoUpload: mocks.photo }));
vi.mock("./admin-profile-editor", () => ({ AdminProfileEditor: mocks.editor }));
vi.mock("./admin-member-bike-panel", () => ({ AdminMemberBikePanel: mocks.bikePanel }));
vi.mock("./admin-member-shelter-panel", () => ({ AdminMemberShelterPanel: mocks.shelterPanel }));
vi.mock("./member-add-ons-panel", () => ({ MemberAddOnsPanel: mocks.addOnsPanel }));
vi.mock("./profile-edit-history", () => ({ ProfileEditHistory: () => null }));
vi.mock("../member-status", () => ({ RoleBadge: () => null, StatusBadge: () => null }));

import { ForbiddenError } from "@playa-os/portal-infra/errors";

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
  mocks.editor.mockReturnValue(null);
  for (const panel of [mocks.bikePanel, mocks.shelterPanel, mocks.addOnsPanel]) panel.mockReturnValue(null);
  mocks.scope.mockResolvedValue({ kind: "annual", year: 2031 });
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

describe("admin member detail scope (playa-0i3qp.11.2.20)", () => {
  /** The editor's props from the last render. */
  const editorProps = () =>
    mocks.editor.mock.calls.at(-1)?.[0] as {
      year?: number;
      actions: { updateProfileFull: (profileId: string, data: unknown) => unknown };
    };

  it("reads and saves the rendered event, and passes its year to the form presets", async () => {
    mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });

    render(await AdminMemberDetailPage(params));

    expect(mocks.profile).toHaveBeenCalledWith("event-a", memberId);
    expect(editorProps().year).toBe(2031);
    await editorProps().actions.updateProfileFull(memberId, {});
    expect(mocks.updateFull).toHaveBeenCalledWith("event-a", memberId, {});
  });

  it("binds the annual token on the annual path", async () => {
    render(await AdminMemberDetailPage(params));

    expect(mocks.profile).toHaveBeenCalledWith("annual:2031", memberId);
    await editorProps().actions.updateProfileFull(memberId, {});
    expect(mocks.updateFull).toHaveBeenCalledWith("annual:2031", memberId, {});
  });

  it("remounts the editor when a soft navigation changes the event for the same member", async () => {
    // A draft typed for event A must not survive into event B's freshly bound save action.
    const mounts = vi.fn();
    mocks.editor.mockImplementation(() => {
      useEffect(() => mounts(), []);
      return null;
    });
    mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });
    const { rerender } = render(await AdminMemberDetailPage(params));

    mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2031 });
    rerender(await AdminMemberDetailPage(params));

    expect(mounts).toHaveBeenCalledTimes(2);
  });

  describe("a scope linked from the members table (#2352 review)", () => {
    const linkedTo = (scope: string) => ({ ...params, searchParams: Promise.resolve({ scope }) });
    const actor = { orgId: "camp", profileId: actorId, role: "admin" };

    it("opens on the linked scope, not the request's selection", async () => {
      mocks.rendered.mockResolvedValue({ kind: "event", event: { id: "event-a" }, year: 2031 });
      mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2031 });

      render(await AdminMemberDetailPage(linkedTo("event-a")));

      expect(mocks.rendered).toHaveBeenCalledWith(actor, "event-a", "manage", { access: "read" });
      expect(mocks.scope).not.toHaveBeenCalled();
      expect(mocks.profile).toHaveBeenCalledWith("event-a", memberId);
      await editorProps().actions.updateProfileFull(memberId, {});
      expect(mocks.updateFull).toHaveBeenCalledWith("event-a", memberId, {});
    });

    it("hands every panel the linked scope, so none reads another tab's event", async () => {
      const eventA = { kind: "event", event: { id: "event-a" }, year: 2031 };
      mocks.rendered.mockResolvedValue(eventA);
      mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2031 });

      render(await AdminMemberDetailPage(linkedTo("event-a")));

      for (const panel of [mocks.bikePanel, mocks.shelterPanel, mocks.addOnsPanel]) {
        expect(panel.mock.calls[0]?.[0]).toMatchObject({ memberId, scope: eventA });
      }
      expect(mocks.scope).not.toHaveBeenCalled();
    });

    it("falls back to the request's selection when the linked scope is no longer usable", async () => {
      mocks.rendered.mockRejectedValue(new ForbiddenError("Event is not available"));
      mocks.scope.mockResolvedValue({ kind: "event", event: { id: "event-b" }, year: 2031 });

      render(await AdminMemberDetailPage(linkedTo("event-gone")));

      expect(mocks.profile).toHaveBeenCalledWith("event-b", memberId);
    });

    it("does not swallow an unexpected resolver failure", async () => {
      mocks.rendered.mockRejectedValue(new Error("db down"));

      await expect(AdminMemberDetailPage(linkedTo("event-a"))).rejects.toThrow("db down");
    });

    it("uses the request's selection when no scope is linked", async () => {
      render(await AdminMemberDetailPage(params));

      expect(mocks.rendered).not.toHaveBeenCalled();
      expect(mocks.profile).toHaveBeenCalledWith("annual:2031", memberId);
    });
  });

  it("binds no token and no year when the scope cannot render", async () => {
    mocks.scope.mockResolvedValue({ kind: "event_required", year: 2031, candidates: [] });

    render(await AdminMemberDetailPage(params));

    expect(mocks.profile).toHaveBeenCalledWith(null, memberId);
    expect(editorProps().year).toBeUndefined();
  });
});
