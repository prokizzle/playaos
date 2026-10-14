import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ context: vi.fn(), sign: vi.fn(), save: vi.fn(), invalidate: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  createProfilePhotoUploadUrl: mocks.sign,
  setProfilePhoto: mocks.save,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberProfile: mocks.invalidate } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { createOriginalPhotoUpload, saveOriginalPhoto } from "./original-photo-actions";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "member-1" });
  mocks.sign
    .mockReset()
    .mockResolvedValue({ ok: true, value: { uploadUrl: "https://storage/upload", key: "member-1/original.jpg" } });
  mocks.save.mockReset().mockResolvedValue({ ok: true, value: { originalUrl: "https://storage/original.jpg" } });
});

describe("original member photo actions", () => {
  it("signs only for the authenticated member", async () => {
    expect((await createOriginalPhotoUpload("image/jpeg")).success).toBe(true);
    expect(mocks.sign).toHaveBeenCalledWith({ profileId: "member-1", contentType: "image/jpeg", kind: "original" });
  });
  it("rejects unsupported types and malformed keys before touching storage", async () => {
    expect(await createOriginalPhotoUpload("image/gif")).toMatchObject({ success: false, code: "VALIDATION" });
    expect(await saveOriginalPhoto("")).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("commits an original without replacing the avatar, using the authenticated org/member", async () => {
    expect((await saveOriginalPhoto("member-1/original.jpg")).success).toBe(true);
    expect(mocks.save).toHaveBeenCalledWith({
      db: {},
      orgId: "org-1",
      profileId: "member-1",
      originalKey: "member-1/original.jpg",
    });
    expect(mocks.invalidate).toHaveBeenCalledOnce();
  });
  it("does not sign or commit when authentication fails", async () => {
    mocks.context.mockRejectedValue(new Error("Unauthorized"));
    expect((await createOriginalPhotoUpload("image/jpeg")).success).toBe(false);
    expect((await saveOriginalPhoto("other/original.jpg")).success).toBe(false);
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("surfaces rejected ownership and never invalidates failed writes", async () => {
    mocks.save.mockResolvedValue({ ok: false, code: "validation", error: "Invalid original photo key" });
    expect(await saveOriginalPhoto("other/original.jpg")).toMatchObject({
      success: false,
      error: "Invalid original photo key",
    });
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });
});
