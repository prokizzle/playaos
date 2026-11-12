import type { PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { profileSchema } from "@/app/(portal)/member/profile/profile-form.schema";

import { buildSelfProfileOperations, type fromApiSelfProfile } from "./self-profile";

const legacy = vi.hoisted(() => ({
  getSelfProfileLegacy: vi.fn(),
  patchSelfProfileLegacy: vi.fn(),
  updateSelfProfileLegacy: vi.fn(),
  searchReferrersLegacy: vi.fn(),
  getReferrerLegacy: vi.fn(),
}));
vi.mock("./self-profile-legacy", () => legacy);
const updateSelfProfile = vi.fn();
const selfProfile = vi.fn();
const getOrg = vi.fn();
const client = () =>
  ({ org: { get: getOrg }, members: { updateSelfProfile, selfProfile } }) as unknown as PlayaOSClient;
beforeEach(() => vi.resetAllMocks());
describe("self profile REST facade", () => {
  it("returns canonical details without a lossy legacy translation or fallback", async () => {
    const details = { profile: { id: "self", bio: null }, campYear: null, yearsAttended: [] };
    selfProfile.mockResolvedValue(details);
    const domain = buildSelfProfileOperations(client, "playaos");
    expect(await domain.getSelfProfileDetails(2030)).toBe(details);
    expect(selfProfile).toHaveBeenCalledWith({ year: 2030 });
    selfProfile.mockRejectedValue(new Error("Details unavailable"));
    await expect(domain.getSelfProfileDetails()).rejects.toThrow("Details unavailable");
    expect(legacy.getSelfProfileLegacy).not.toHaveBeenCalled();
  });
  it("reads one event's details by eventId, sending a given year with it (playa-0i3qp.11.4.21)", async () => {
    selfProfile.mockResolvedValue({ profile: { id: "self" }, campYear: null, yearsAttended: [], eventId: "e-1" });
    const domain = buildSelfProfileOperations(client, "playaos");
    await domain.getSelfProfileDetails(undefined, "e-1");
    expect(selfProfile).toHaveBeenLastCalledWith({ eventId: "e-1" });
    // An unmapped, undated event resolves only with a year; the API keeps a mapped event's own year.
    await domain.getSelfProfileDetails(2030, "e-1");
    expect(selfProfile).toHaveBeenLastCalledWith({ eventId: "e-1", year: 2030 });
    await domain.getSelfProfileDetails();
    expect(selfProfile).toHaveBeenLastCalledWith(undefined);
  });
  it("maps the existing form and preserves explicit false, arrays, and travel fields", async () => {
    const domain = buildSelfProfileOperations(client, "playaos");
    const data = profileSchema.parse({
      first_name: "Ada",
      last_name: "Lovelace",
      has_epipen: false,
      show_socials_in_directory: false,
      arrival_date: "2026-08-22",
      transport_mode: "burner_air",
      burner_air_arrival_date: "2026-08-22",
      burner_air_arrival_time: "12:30",
      dietary_restrictions: ["vegan"],
    });
    await domain.updateSelfProfile("legacy-id", data, 2026);
    expect(updateSelfProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        year: 2026,
        profile: expect.objectContaining({
          firstName: "Ada",
          lastName: "Lovelace",
          hasEpipen: false,
          showSocialsInDirectory: false,
          dietaryRestrictions: ["vegan"],
        }),
        campYear: expect.objectContaining({
          arrivalDate: "2026-08-22",
          transportMode: "burner_air",
          burnerAirArrivalTime: "12:30",
        }),
      }),
    );
    expect(updateSelfProfile.mock.calls[0][0]).not.toHaveProperty("userId");
    expect(legacy.updateSelfProfileLegacy).not.toHaveBeenCalled();
  });
  it("forwards partial edits without filling unrelated fields", async () => {
    const input = { profile: { emergencyContactPhone: "123" } };
    await buildSelfProfileOperations(client, "playaos").patchSelfProfile("legacy-id", input);
    expect(updateSelfProfile).toHaveBeenCalledWith(input);
    expect(updateSelfProfile.mock.calls[0]).toHaveLength(1);
  });
  it("sends a profile-only save with scope=profile and reads the profile alone (playa-0i3qp.11.4.19)", async () => {
    const input = { profile: { bio: "hi" }, yearsAttended: [2024] };
    const domain = buildSelfProfileOperations(client, "playaos");
    await domain.patchSelfProfile("legacy-id", input, { scope: "profile" });
    expect(updateSelfProfile).toHaveBeenCalledWith(input, { scope: "profile" });
    const details = { profile: { id: "self" }, campYear: null, yearsAttended: [2024], eventId: null };
    selfProfile.mockResolvedValue(details);
    expect(await domain.getSelfProfileOnly()).toBe(details);
    expect(selfProfile).toHaveBeenCalledWith({ scope: "profile" });
  });
  it("refuses a profile-only read on the legacy backend", async () => {
    await expect(buildSelfProfileOperations(client, "legacy").getSelfProfileOnly()).rejects.toThrow(
      "Canonical profile details require the PlayaOS backend",
    );
    expect(selfProfile).not.toHaveBeenCalled();
  });
  it("surfaces upstream failures without legacy writes", async () => {
    updateSelfProfile.mockRejectedValue(new Error("unavailable"));
    await expect(
      buildSelfProfileOperations(client, "playaos").patchSelfProfile("id", { profile: { bio: "test" } }),
    ).rejects.toThrow("unavailable");
    expect(legacy.patchSelfProfileLegacy).not.toHaveBeenCalled();
  });
  it("omits year for the canonical active camp year and preserves explicit year callers", async () => {
    const payload = {
      profile: { firstName: "Jane", lastName: "Doe", id: "camp-profile", referralCode: "JANE" },
      campYear: { year: 2027, attendanceResponse: "attending" },
      yearsAttended: [2025],
    } as Parameters<typeof fromApiSelfProfile>[0];
    selfProfile.mockResolvedValue(payload);
    const domain = buildSelfProfileOperations(client, "playaos");
    const profile = await domain.getSelfProfile("legacy-auth-id");
    expect(selfProfile).toHaveBeenLastCalledWith({ year: undefined });
    expect(profile?.id).toBe("camp-profile");
    expect(profile?.is_attending_this_year).toBe(true);
    await domain.getSelfProfile("legacy-auth-id", 2025);
    expect(selfProfile).toHaveBeenLastCalledWith({ year: 2025 });
    expect(legacy.getSelfProfileLegacy).not.toHaveBeenCalled();
  });
  it("keeps legacy behavior when selected", async () => {
    const input = { profile: { bio: "test" } };
    await buildSelfProfileOperations(client, "legacy").patchSelfProfile("id", input);
    expect(legacy.patchSelfProfileLegacy).toHaveBeenCalledWith("id", input);
    expect(updateSelfProfile).not.toHaveBeenCalled();
  });
});

it("resolves the profile year with its own backend client", async () => {
  getOrg.mockResolvedValue({ activeCampYear: 2030 });
  expect(await buildSelfProfileOperations(client, "playaos").getSelfProfileYear()).toBe(2030);
  expect(getOrg).toHaveBeenCalledOnce();
  getOrg.mockClear();
  expect(await buildSelfProfileOperations(client, "legacy").getSelfProfileYear()).toBe(new Date().getFullYear());
  expect(getOrg).not.toHaveBeenCalled();
});
