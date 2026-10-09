import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createServerSupabaseClient,
  getGlobalAccountById,
  isPlatformStaff,
  isAccountDeletionPending,
  notFound,
  orgFindFirst,
  profileFindFirst,
  redirect,
} = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  getGlobalAccountById: vi.fn(),
  isPlatformStaff: vi.fn(),
  isAccountDeletionPending: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  orgFindFirst: vi.fn(),
  profileFindFirst: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

const PLATFORM_USER = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "staff@example.com",
  user_metadata: {
    first_name: "Staff",
    last_name: "Member",
  },
};

const mockSupabaseUser = (user: typeof PLATFORM_USER | null) => {
  createServerSupabaseClient.mockResolvedValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
    },
  });
};

vi.mock("next/navigation", () => ({
  notFound,
  redirect,
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { query: { organizations: { findFirst: orgFindFirst }, profiles: { findFirst: profileFindFirst } } },
  getGlobalAccountById,
  isPlatformStaff,
  isAccountDeletionPending,
  organizations: {},
  profiles: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

vi.mock("./supabase-server", () => ({ createServerSupabaseClient }));

import { getPlatformUser, requireOrgAccess, requirePlatformStaff } from "./platform-auth";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ROW = { id: ORG_ID, name: "Camp Foo", slug: "camp-foo" };

beforeEach(() => {
  vi.clearAllMocks();
  isAccountDeletionPending.mockReset().mockResolvedValue(false);
  mockSupabaseUser(PLATFORM_USER);
  getGlobalAccountById.mockResolvedValue({
    id: USER_ID,
    email: "owner@example.com",
    firstName: null,
    lastName: null,
    status: "active",
  });
});

describe("requirePlatformStaff", () => {
  it("returns the platform user when the authenticated user is platform staff", async () => {
    isPlatformStaff.mockResolvedValue(true);

    await expect(requirePlatformStaff()).resolves.toEqual({
      id: PLATFORM_USER.id,
      email: PLATFORM_USER.email,
      firstName: "Staff",
      lastName: "Member",
    });
    expect(isPlatformStaff).toHaveBeenCalledWith(PLATFORM_USER.id);
    expect(notFound).not.toHaveBeenCalled();
  });

  it("hides the moderation surface from authenticated non-staff users", async () => {
    isPlatformStaff.mockResolvedValue(false);

    await expect(requirePlatformStaff()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(isPlatformStaff).toHaveBeenCalledWith(PLATFORM_USER.id);
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("redirects unauthenticated users to login before checking staff membership", async () => {
    mockSupabaseUser(null);

    await expect(requirePlatformStaff()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(redirect).toHaveBeenCalledWith("/login");
    expect(isPlatformStaff).not.toHaveBeenCalled();
  });

  it("redirects when the global account is inactive after Apple revocation", async () => {
    getGlobalAccountById.mockResolvedValue({
      id: PLATFORM_USER.id,
      email: PLATFORM_USER.email,
      firstName: null,
      lastName: null,
      status: "inactive",
    });

    await expect(requirePlatformStaff()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(isPlatformStaff).not.toHaveBeenCalled();
  });
});

describe("requireOrgAccess", () => {
  it("returns the org when the user is the org owner", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: USER_ID });
    profileFindFirst.mockResolvedValue(undefined);
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toMatchObject({ id: ORG_ID });
    expect(profileFindFirst).not.toHaveBeenCalled();
    expect(getGlobalAccountById).toHaveBeenCalledWith(USER_ID);
  });

  it("returns null when the org owner global account is inactive", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: USER_ID });
    getGlobalAccountById.mockResolvedValue({
      id: USER_ID,
      email: "owner@example.com",
      firstName: null,
      lastName: null,
      status: "inactive",
    });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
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

describe("pending global deletion", () => {
  it("refuses a still-valid platform session", async () => {
    isAccountDeletionPending.mockResolvedValue(true);
    expect(await getPlatformUser()).toBeNull();
    expect(getGlobalAccountById).not.toHaveBeenCalled();
  });
  it("refuses owner access without trusting the caller's prior check", async () => {
    isAccountDeletionPending.mockResolvedValue(true);
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: USER_ID });
    expect(await requireOrgAccess(ORG_ID, USER_ID)).toBeNull();
  });
});
