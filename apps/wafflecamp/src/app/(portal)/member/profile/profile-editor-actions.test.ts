import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMemberProfile, saveMemberProfile } from "./profile-editor-actions";

const mocks = vi.hoisted(() => ({
  year: vi.fn(),
  eventYear: vi.fn(),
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
      // The server's year for the selected event, read fresh at save time (#2522 review, r4563613261).
      memberPortal: { getOnboarding: mocks.eventYear },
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
  mocks.eventYear.mockResolvedValue({ year: 2031 });
  mocks.write.mockResolvedValue(undefined);
});

describe("canonical member profile actions", () => {
  it("loads the actual backend camp year and propagates unavailable reads", async () => {
    const data = { profile: { id: "session-profile" }, campYear: null, yearsAttended: [] };
    mocks.read.mockResolvedValue(data);
    expect(await loadMemberProfile(undefined)).toEqual({ success: true, data });
    expect(mocks.read).toHaveBeenCalledWith(2031);
    mocks.read.mockRejectedValue(new Error("Profile unavailable"));
    expect(await loadMemberProfile(undefined)).toMatchObject({ success: false, error: "Profile unavailable" });
  });

  it("binds writes to session identity and backend year while preserving explicit clears", async () => {
    await saveMemberProfile(undefined, undefined, {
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
    expect(await saveMemberProfile(undefined, undefined, { profile: { bio: "Hello" } })).toMatchObject({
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
    await saveMemberProfile(undefined, undefined, {
      year,
      campYear: { attendanceResponse: "attending", transportMode: null },
    }),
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
  await loadMemberProfile(undefined);
  expect(mocks.read).toHaveBeenCalledWith(2030);
  expect(
    await saveMemberProfile(undefined, undefined, { year: 2030, campYear: { arrivalDate: "2030-08-25" } }),
  ).toMatchObject({
    success: false,
  });
  expect(mocks.write).not.toHaveBeenCalled();
});

it("allows global profile and history edits without retargeting annual data", async () => {
  expect(
    await saveMemberProfile(undefined, undefined, { year: 1999, profile: { bio: null }, yearsAttended: [] }),
  ).toMatchObject({
    success: true,
  });
  expect(mocks.write).toHaveBeenCalledWith("session-profile", {
    year: 2031,
    profile: { bio: null },
    campYear: undefined,
    yearsAttended: [],
  });
});

// playa-0i3qp.11.140: the editor's actions take the scope (and year) the page rendered for.
const EVENT_A = "11111111-1111-4111-8111-111111111111";

describe("canonical member profile actions in a selected event", () => {
  it("loads the rendered event, not the configured year", async () => {
    mocks.read.mockResolvedValue({ profile: { id: "session-profile" }, campYear: null, yearsAttended: [] });
    expect(await loadMemberProfile({ eventId: EVENT_A, year: 2031 })).toMatchObject({ success: true });
    expect(mocks.read).toHaveBeenCalledWith(2031, EVENT_A);
    expect(mocks.year).not.toHaveBeenCalled();
  });

  it("writes travel fields with the event, and attendance history through scope=profile", async () => {
    expect(
      await saveMemberProfile({ eventId: EVENT_A }, 2031, {
        year: 2031,
        profile: { bio: "Hi" },
        campYear: { arrivalDate: "2031-08-25" },
        yearsAttended: [2030],
      }),
    ).toMatchObject({ success: true });
    expect(mocks.write).toHaveBeenNthCalledWith(1, "session-profile", {
      profile: { bio: "Hi" },
      campYear: { arrivalDate: "2031-08-25" },
      eventId: EVENT_A,
    });
    expect(mocks.write).toHaveBeenNthCalledWith(2, "session-profile", { yearsAttended: [2030] }, { scope: "profile" });
    expect(mocks.year).not.toHaveBeenCalled();
  });

  it("sends the selection's own year with the event, never a substituted one", async () => {
    await saveMemberProfile({ eventId: EVENT_A, year: 2031 }, 2031, { year: 2031, campYear: { arrivalDate: null } });
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.write).toHaveBeenCalledWith("session-profile", {
      profile: undefined,
      campYear: { arrivalDate: null },
      eventId: EVENT_A,
      year: 2031,
    });
  });

  it("saves profile-only edits without the event, so a non-participant can still edit them", async () => {
    await saveMemberProfile({ eventId: EVENT_A }, 2031, { year: 2031, profile: { bio: null } });
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.write).toHaveBeenCalledWith("session-profile", { profile: { bio: null } }, { scope: "profile" });
  });

  it("refuses a travel save from a page for another year", async () => {
    expect(
      await saveMemberProfile({ eventId: EVENT_A }, 2031, { year: 2030, campYear: { arrivalDate: "2030-08-25" } }),
    ).toMatchObject({
      success: false,
      error: "The camp year changed. Reload your profile before saving annual details.",
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("shows the API's refusal for a non-participant's travel save, and saves nothing after it", async () => {
    mocks.write.mockRejectedValueOnce(new Error("Member does not take part in this event"));
    expect(
      await saveMemberProfile({ eventId: EVENT_A }, 2031, {
        year: 2031,
        campYear: { arrivalDate: "2031-08-25" },
        yearsAttended: [2030],
      }),
    ).toMatchObject({ success: false, error: "Member does not take part in this event" });
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });

  it.each([
    ["a malformed scope", { eventId: "not-a-uuid" }],
    ["extra keys", { eventId: EVENT_A, year: 2031, orgId: "other" }],
  ])("refuses %s as a stale page", async (_label, scope) => {
    expect(await saveMemberProfile(scope, 2031, { profile: { bio: null } })).toMatchObject({ success: false });
    expect(await loadMemberProfile(scope)).toMatchObject({ success: false });
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
