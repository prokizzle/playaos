import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
  save: vi.fn(),
  detail: vi.fn(),
  list: vi.fn(),
  self: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireFullAdminContext: mocks.guard }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { profiles: { findFirst: mocks.find } } } }));
vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  createProfilePhotoUploadUrl: mocks.create,
  setProfilePhoto: mocks.save,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminMemberDetail: mocks.detail, adminProfiles: mocks.list, memberProfile: mocks.self },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ deleteFile: mocks.remove }));

import { dbAdmin } from "@playa-os/db/client";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { createAdminMemberPhotoUpload, saveAdminMemberPhoto } from "./photo-actions";

const MEMBER = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const KEY = `${MEMBER}/upload.jpg`;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.guard.mockResolvedValue({ orgId: ORG, profileId: OTHER, role: "admin" });
  mocks.find.mockResolvedValue({ id: MEMBER });
  mocks.create.mockResolvedValue({
    ok: true,
    value: { uploadUrl: "https://storage.example/upload", key: KEY, token: "private", path: KEY },
  });
  mocks.save.mockResolvedValue({
    ok: true,
    value: { avatarUrl: "https://storage.example/avatar", originalUrl: "retained" },
  });
});

describe("administrator member photo actions", () => {
  it.each(["member", "membership scoped admin", "finance scoped admin", "developer only"])(
    "rejects %s before querying or granting storage",
    async () => {
      mocks.guard.mockRejectedValue(new ForbiddenError());
      expect(await createAdminMemberPhotoUpload(MEMBER, "image/jpeg")).toMatchObject({
        success: false,
        code: "FORBIDDEN",
      });
      expect(await saveAdminMemberPhoto(MEMBER, KEY)).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(mocks.guard).toHaveBeenCalledTimes(2);
      expect(mocks.find).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    },
  );

  it("scopes the preflight by target and actor org before issuing a bounded grant", async () => {
    expect(await createAdminMemberPhotoUpload(MEMBER, "image/jpeg")).toEqual({
      success: true,
      data: { uploadUrl: "https://storage.example/upload", key: KEY },
    });
    const query = new PgDialect().sqlToQuery(mocks.find.mock.calls[0][0].where);
    expect(query.params).toEqual([MEMBER, ORG]);
    expect(query.sql).toContain('"profiles"."org_id"');
    expect(mocks.create).toHaveBeenCalledWith({ profileId: MEMBER, contentType: "image/jpeg" });
  });

  it.each(["missing", "foreign org"])("refuses a %s target before granting or committing", async () => {
    mocks.find.mockResolvedValue(undefined);
    expect(await createAdminMemberPhotoUpload(MEMBER, "image/png")).toMatchObject({
      success: false,
      code: "NOT_FOUND",
    });
    expect(await saveAdminMemberPhoto(MEMBER, KEY)).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("rechecks authorization and target on commit and never submits an original replacement", async () => {
    await createAdminMemberPhotoUpload(MEMBER, "image/jpeg");
    expect(await saveAdminMemberPhoto(MEMBER, KEY)).toEqual({
      success: true,
      data: { url: "https://storage.example/avatar" },
    });
    expect(mocks.guard).toHaveBeenCalledTimes(2);
    expect(mocks.find).toHaveBeenCalledTimes(2);
    const query = new PgDialect().sqlToQuery(mocks.find.mock.calls[1][0].where);
    expect(query.params).toEqual([MEMBER, ORG]);
    expect(mocks.save).toHaveBeenCalledWith({ db: dbAdmin, orgId: ORG, profileId: MEMBER, key: KEY });
    expect(mocks.detail).toHaveBeenCalledWith(MEMBER);
    expect(mocks.list).toHaveBeenCalledOnce();
    expect(mocks.self).toHaveBeenCalledOnce();
  });

  it("rejects malformed metadata and foreign or traversal keys before storage", async () => {
    for (const [id, mime] of [
      ["invalid", "image/jpeg"],
      [MEMBER, "image/svg+xml"],
    ]) {
      expect(await createAdminMemberPhotoUpload(id, mime)).toMatchObject({ success: false, code: "VALIDATION" });
    }
    for (const key of [
      "",
      `${OTHER}/upload.jpg`,
      `${MEMBER}/../other.jpg`,
      "https://evil.example/photo.jpg",
      `${MEMBER}/upload.svg`,
    ]) {
      expect(await saveAdminMemberPhoto(MEMBER, key)).toMatchObject({ success: false, code: "VALIDATION" });
    }
    expect(mocks.find).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each(["validation", "not_found", "internal"])(
    "preserves helper %s failure without invalidation or deleting uploaded bytes",
    async (code) => {
      mocks.create.mockResolvedValue({ ok: false, code, error: "Storage failure" });
      mocks.save.mockResolvedValue({ ok: false, code, error: "Storage failure" });
      expect(await createAdminMemberPhotoUpload(MEMBER, "image/jpeg")).toMatchObject({ success: false });
      expect(await saveAdminMemberPhoto(MEMBER, KEY)).toMatchObject({ success: false });
      expect(mocks.detail).not.toHaveBeenCalled();
      expect(mocks.list).not.toHaveBeenCalled();
      expect(mocks.self).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
    },
  );

  it("does not delete a potentially committed key after an ambiguous exception", async () => {
    mocks.save.mockRejectedValue(new Error("Connection lost after commit"));
    expect(await saveAdminMemberPhoto(MEMBER, KEY)).toMatchObject({ success: false });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.detail).not.toHaveBeenCalled();
  });
});
