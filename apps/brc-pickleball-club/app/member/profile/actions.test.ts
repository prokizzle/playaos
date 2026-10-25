import { createClient } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createMemberPhotoUpload,
  loadMemberProfile,
  saveMemberProfile,
  saveMemberPhoto,
  saveMemberPreferences,
  saveMemberYearJoined,
} from "../actions";

afterEach(() => vi.unstubAllGlobals());

it("preserves the supported self-update URL and session-token protocol for year joined", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ profileId: "self" }));
  vi.stubGlobal("fetch", request);
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp", profileId: "self" },
    session: { accessToken: "member-token" },
    client: createClient({ baseUrl: "https://api.test", apiKey: "camp-key" }).withMember("member-token"),
  });
  expect(await saveMemberYearJoined(null)).toEqual({ ok: true, value: undefined });
  expect(request).toHaveBeenCalledWith(
    "https://api.test/api/v1/members/me",
    expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ yearJoined: null }),
      headers: expect.objectContaining({ Authorization: "Bearer camp-key", "X-PlayaOS-Member-Token": "member-token" }),
    }),
  );
});

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  year: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
  upload: vi.fn(),
  photo: vi.fn(),
  preferences: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: mocks.session }));
vi.mock("@/lib/playaos/member-context", () => ({ readMemberCampYear: mocks.year }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("../shifts/actions", () => ({ signupForMemberShift: vi.fn(), cancelMemberShiftSignup: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.year.mockResolvedValue(2031);
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp", profileId: "self" },
    client: {
      members: {
        selfProfile: mocks.read,
        updateSelfProfile: mocks.write,
        createPhotoUploadUrl: mocks.upload,
        setPhoto: mocks.photo,
        updatePreferences: mocks.preferences,
      },
    },
  });
});
it("binds every save to session context and preserves unsupported-field rejections", async () => {
  expect((await saveMemberProfile({ profile: { bio: null }, year: 2026 })).ok).toBe(true);
  expect(mocks.write).toHaveBeenCalledWith({ profile: { bio: null }, year: 2031 });
  expect((await saveMemberProfile({ profile: { role: "admin" } } as never)).ok).toBe(false);
  expect(mocks.write).toHaveBeenCalledOnce();
});
it("returns serializable failures when profile reads fail and does not invent empty success", async () => {
  mocks.read.mockRejectedValue(new Error("upstream failed"));
  expect(await loadMemberProfile()).toMatchObject({ ok: false });
});
it("guards signed upload and photo completion independently, preserving the original on recrop", async () => {
  mocks.upload.mockResolvedValue({ uploadUrl: "https://storage.test/upload", key: "self/avatar" });
  mocks.photo.mockResolvedValue({
    avatarUrl: "https://storage.test/avatar",
    originalUrl: "https://storage.test/original",
  });
  expect(await createMemberPhotoUpload({ contentType: "image/jpeg", kind: "avatar" })).toEqual({
    ok: true,
    value: { uploadUrl: "https://storage.test/upload", key: "self/avatar" },
  });
  expect(await saveMemberPhoto({ key: "self/avatar" })).toEqual({
    ok: true,
    value: { url: "https://storage.test/avatar" },
  });
  expect(mocks.photo).toHaveBeenCalledWith({ key: "self/avatar" });
  mocks.session.mockResolvedValue(null);
  expect((await saveMemberPhoto({ key: "self/avatar" })).ok).toBe(false);
  expect(mocks.photo).toHaveBeenCalledOnce();
});
it("allows communication preference false without permitting admin notification edits", async () => {
  expect((await saveMemberPreferences({ emailMarketingOptIn: false })).ok).toBe(true);
  expect(mocks.preferences).toHaveBeenCalledWith({ emailMarketingOptIn: false });
  expect((await saveMemberPreferences({ adminNotifications: { applications: true } } as never)).ok).toBe(false);
  expect(mocks.preferences).toHaveBeenCalledOnce();
});
