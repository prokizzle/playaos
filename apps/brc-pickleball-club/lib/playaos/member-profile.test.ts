import type { PlayaOSClient } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

import { readMemberProfile, writeMemberProfile } from "./member-profile";

const read = vi.fn();
const write = vi.fn();
const ctx = {
  claims: { orgId: "camp", profileId: "self" },
  client: { members: { selfProfile: read, updateSelfProfile: write } } as unknown as PlayaOSClient,
};
beforeEach(() => vi.resetAllMocks());

it("reads only the verified self profile for the supplied configured year", async () => {
  const details = { profile: { id: "self" }, campYear: { year: 2031 }, yearsAttended: [] };
  read.mockResolvedValue(details);
  expect(await readMemberProfile(ctx, 2031)).toBe(details);
  expect(read).toHaveBeenCalledWith({ year: 2031 });
  read.mockResolvedValue({ ...details, profile: { id: "another-member" } });
  await expect(readMemberProfile(ctx, 2031)).rejects.toThrow("does not match");
  read.mockResolvedValue({ ...details, campYear: { year: 2026 } });
  await expect(readMemberProfile(ctx, 2031)).rejects.toThrow("does not match");
});
it("preserves explicit clears and false while overriding caller year without filling hidden sections", async () => {
  await writeMemberProfile(ctx, 2031, {
    year: 2026,
    profile: { bio: null, dietaryRestrictions: [], showSocialsInDirectory: false },
    yearsAttended: [],
  });
  expect(write).toHaveBeenCalledWith({
    year: 2031,
    profile: { bio: null, dietaryRestrictions: [], showSocialsInDirectory: false },
    yearsAttended: [],
  });
  expect(write.mock.calls[0][0]).not.toHaveProperty("campYear");
});
it("forwards an explicit last-name clear accepted by the self-profile contract", async () => {
  await writeMemberProfile(ctx, 2031, { profile: { lastName: "" } });
  expect(write).toHaveBeenCalledWith({ year: 2031, profile: { lastName: "" } });
});
it("retains the self-profile contract's required first name and name length limits", async () => {
  await expect(writeMemberProfile(ctx, 2031, { profile: { firstName: "   " } })).rejects.toThrow();
  await expect(writeMemberProfile(ctx, 2031, { profile: { lastName: "x".repeat(201) } })).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});

it.each([
  { profile: { role: "admin" } },
  { userId: "other", profile: { bio: "x" } },
  { campYear: { attendanceResponse: "attending" } },
  { profile: { profilePhotoPath: "arbitrary" } },
])("rejects unsupported/privileged writes %j before calling the API", async (input) => {
  await expect(writeMemberProfile(ctx, 2031, input as never)).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
});
it("propagates upstream profile failures without synthesizing an empty member", async () => {
  read.mockRejectedValue(new Error("Profile unavailable"));
  await expect(readMemberProfile(ctx, 2031)).rejects.toThrow("Profile unavailable");
});
