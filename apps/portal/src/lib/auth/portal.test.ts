import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuth,
  mockCurrentUser,
  mockHeaders,
  mockResolveOrgFromHost,
  mockProfilesFindFirst,
  mockOrgAbilitiesFindMany,
  mockUpdate,
  mockUpdateSet,
  mockUpdateWhere,
  mockInsert,
  mockInsertValues,
  mockBuildOrgAbility,
  mockIsPlainFeaturesObject,
} = vi.hoisted(() => {
  const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
  const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
  const mockUpdate = vi.fn().mockReturnValue({ set: mockUpdateSet });
  const mockInsertValues = vi.fn().mockResolvedValue(undefined);
  const mockInsert = vi.fn().mockReturnValue({ values: mockInsertValues });
  return {
    mockAuth: vi.fn(),
    mockCurrentUser: vi.fn(),
    mockHeaders: vi.fn(),
    mockResolveOrgFromHost: vi.fn(),
    mockProfilesFindFirst: vi.fn(),
    mockOrgAbilitiesFindMany: vi.fn().mockResolvedValue([]),
    mockUpdate,
    mockUpdateSet,
    mockUpdateWhere,
    mockInsert,
    mockInsertValues,
    mockBuildOrgAbility: vi.fn().mockReturnValue({ rules: [] }),
    mockIsPlainFeaturesObject: vi.fn().mockReturnValue(false),
  };
});

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
  currentUser: () => mockCurrentUser(),
}));

vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));

vi.mock("@/lib/org-context", () => ({
  resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      profiles: { findFirst: mockProfilesFindFirst },
      orgAbilities: { findMany: mockOrgAbilitiesFindMany },
    },
    update: mockUpdate,
    insert: mockInsert,
  },
}));

// Schema module is intentionally NOT mocked — its constants are just
// drizzle pgTable refs that don't trigger DB calls at import time. Mocking
// only the keys we use here would break the transitive load through
// relations.ts (which references every table).

vi.mock("@playa-os/casl", () => ({
  buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args),
  isPlainFeaturesObject: (...args: unknown[]) => mockIsPlainFeaturesObject(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logInfo: vi.fn(),
}));

import { AuthError } from "@playa-os/portal-infra/errors/errors";

import { requirePortalAuth } from "./portal";

const ORG = {
  id: "org-1",
  slug: "waffles",
  name: "Waffles",
  features: null,
};

beforeEach(() => {
  mockAuth.mockReset();
  mockCurrentUser.mockReset();
  mockHeaders.mockReset();
  mockResolveOrgFromHost.mockReset();
  mockProfilesFindFirst.mockReset();
  mockUpdateWhere.mockClear();
  mockUpdateSet.mockClear();
  mockUpdate.mockClear();
  mockInsertValues.mockClear();
  mockInsert.mockClear();
});

describe("requirePortalAuth", () => {
  it("throws AuthError when no Clerk userId", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when x-org-host header is missing", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when org cannot be resolved from host", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.example.com" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("resolves org + profile via clerkUserId for the normal path", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-1",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.clerkUserId).toBe("clerk-1");
    expect(result.role).toBe("member");
    expect(result.email).toBe("test@example.com");
    // No invite-path side effects on the happy path
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("invite path: matches by email then backfills clerkUserId on the profile", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-2" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    // First findFirst (clerkUserId lookup) → null
    // Second findFirst (email lookup inside the invite loop) → match w/ null clerkUserId
    mockProfilesFindFirst
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: "profile-2", email: "invitee@example.com", role: "applicant", clerkUserId: null });

    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "invitee@example.com" }],
      primaryEmailAddress: { emailAddress: "invitee@example.com" },
    });

    const result = await requirePortalAuth();

    expect(result.profileId).toBe("profile-2");
    expect(result.clerkUserId).toBe("clerk-2");
    // backfill ran
    expect(mockUpdateSet).toHaveBeenCalledWith({ clerkUserId: "clerk-2" });
  });

  it("auto-creates an applicant profile for a brand-new SSO user with no pre-existing record", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-3" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    // clerkUserId lookup → null. Email lookup → null. After insert, re-read finds the new row.
    mockProfilesFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      id: "new-profile-id",
      email: "newuser@example.com",
      role: "applicant",
      clerkUserId: "clerk-3",
    });

    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "newuser@example.com" }],
      primaryEmailAddress: { emailAddress: "newuser@example.com" },
      firstName: "New",
      lastName: "User",
    });

    const result = await requirePortalAuth();

    expect(mockInsert).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkUserId: "clerk-3",
        email: "newuser@example.com",
        orgId: "org-1",
        role: "applicant",
        status: "applicant",
      }),
    );
    expect(result.profileId).toBe("new-profile-id");
  });
});
