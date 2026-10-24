import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMemberProfile, saveMemberProfile } from "./profile-editor-actions";

const mocks = vi.hoisted(() => ({
  year: vi.fn(),
  read: vi.fn(),
  write: vi.fn(),
  invalidate: vi.fn(),
  identify: vi.fn(),
  track: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({
    member: { id: "session-profile" },
    domains: {
      members: { getSelfProfileYear: mocks.year, getSelfProfileDetails: mocks.read, patchSelfProfile: mocks.write },
    },
  })),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: mocks.invalidate } }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: { PROFILE_UPDATED: "profile_updated" },
  identifyFromDb: mocks.identify,
  track: mocks.track,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.year.mockResolvedValue(2031);
  mocks.write.mockResolvedValue(undefined);
});

describe("canonical member profile actions", () => {
  it("loads the actual backend camp year and propagates unavailable reads", async () => {
    const data = { profile: { id: "session-profile" }, campYear: null, yearsAttended: [] };
    mocks.read.mockResolvedValue(data);
    expect(await loadMemberProfile()).toEqual({ success: true, data });
    expect(mocks.read).toHaveBeenCalledWith(2031);
    mocks.read.mockRejectedValue(new Error("Profile unavailable"));
    expect(await loadMemberProfile()).toMatchObject({ success: false, error: "Profile unavailable" });
  });

  it("binds writes to session identity and backend year while preserving explicit clears", async () => {
    await saveMemberProfile({
      year: 2031,
      profile: { bio: null, dietaryRestrictions: [], showSocialsInDirectory: false },
      campYear: { transportMode: null, containerItemCount: 0 },
      yearsAttended: [],
    });
    expect(mocks.write).toHaveBeenCalledWith("session-profile", {
      year: 2031,
      profile: { bio: null, dietaryRestrictions: [], showSocialsInDirectory: false },
      campYear: { transportMode: null, containerItemCount: 0 },
      yearsAttended: [],
    });
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.track).toHaveBeenCalledWith("session-profile", "profile_updated");
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("leaves failed writes unsaved and propagates the API failure", async () => {
    mocks.write.mockRejectedValue(new Error("Update forbidden"));
    expect(await saveMemberProfile({ profile: { bio: "Hello" } })).toMatchObject({
      success: false,
      error: "Update forbidden",
    });
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });
});

it.each([2030, undefined])("rejects annual edits from a stale or missing displayed year (%s)", async (year) => {
  expect(
    await saveMemberProfile({ year, campYear: { attendanceResponse: "attending", transportMode: null } }),
  ).toMatchObject({
    success: false,
    error: "The camp year changed. Reload your profile before saving annual details.",
  });
  expect(mocks.write).not.toHaveBeenCalled();
  expect(mocks.invalidate).not.toHaveBeenCalled();
  expect(mocks.identify).not.toHaveBeenCalled();
  expect(mocks.track).not.toHaveBeenCalled();
});

it("does not redirect an old page's annual edits after the active camp year changes", async () => {
  mocks.year.mockResolvedValueOnce(2030).mockResolvedValue(2031);
  mocks.read.mockResolvedValue({ profile: { id: "session-profile" }, campYear: null, yearsAttended: [] });
  await loadMemberProfile();
  expect(mocks.read).toHaveBeenCalledWith(2030);
  expect(await saveMemberProfile({ year: 2030, campYear: { arrivalDate: "2030-08-25" } })).toMatchObject({
    success: false,
  });
  expect(mocks.write).not.toHaveBeenCalled();
});

it("allows global profile and history edits without retargeting annual data", async () => {
  expect(await saveMemberProfile({ year: 1999, profile: { bio: null }, yearsAttended: [] })).toMatchObject({
    success: true,
  });
  expect(mocks.write).toHaveBeenCalledWith("session-profile", {
    year: 2031,
    profile: { bio: null },
    campYear: undefined,
    yearsAttended: [],
  });
});
