import { beforeEach, describe, expect, it, vi } from "vitest";

const { orgFindFirst, profileFindFirst } = vi.hoisted(() => ({
  orgFindFirst: vi.fn(),
  profileFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  db: { query: { organizations: { findFirst: orgFindFirst }, profiles: { findFirst: profileFindFirst } } },
  organizations: {},
  profiles: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

vi.mock("./supabase-server", () => ({ createServerSupabaseClient: vi.fn() }));

import { requireOrgAccess } from "./platform-auth";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ROW = { id: ORG_ID, name: "Camp Foo", slug: "camp-foo" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("requireOrgAccess", () => {
  it("returns the org when the user is the org owner", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: USER_ID });
    profileFindFirst.mockResolvedValue(undefined);
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toMatchObject({ id: ORG_ID });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("returns the org when the user has an active super_admin profile in the org", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: "someone-else" });
    profileFindFirst.mockResolvedValue({ id: "profile-1", role: "super_admin", status: "active" });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toMatchObject({ id: ORG_ID });
  });

  it("returns null when the super_admin profile is not active (e.g. invite_sent or deactivated)", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: "someone-else" });
    profileFindFirst.mockResolvedValue({ id: "profile-1", role: "super_admin", status: "invite_sent" });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
  });

  it("returns null when the user is neither owner nor super_admin of the org", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: "someone-else" });
    profileFindFirst.mockResolvedValue({ id: "profile-1", role: "admin" });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
  });

  it("returns null when the org does not exist", async () => {
    orgFindFirst.mockResolvedValue(undefined);
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
  });
});
