import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Use vi.hoisted() so variables are available inside vi.mock() factories
const {
  mockAuth,
  mockCurrentUser,
  mockHeaders,
  mockResolveOrgFromHost,
  mockDbQuery,
  mockDbUpdate,
  mockDbSet,
  mockBuildOrgAbility,
} = vi.hoisted(() => {
  const mockDbWhere = vi.fn();
  const mockDbSet = vi.fn().mockReturnValue({ where: mockDbWhere });
  const mockDbUpdate = vi.fn().mockReturnValue({ set: mockDbSet });
  return {
    mockAuth: vi.fn(),
    mockCurrentUser: vi.fn(),
    mockHeaders: vi.fn(),
    mockResolveOrgFromHost: vi.fn(),
    mockDbQuery: {
      profiles: { findFirst: vi.fn() },
      orgAbilities: { findMany: vi.fn() },
    },
    mockDbUpdate,
    mockDbSet,
    mockBuildOrgAbility: vi.fn(),
  };
});

vi.mock("@clerk/nextjs/server", () => ({ auth: () => mockAuth(), currentUser: () => mockCurrentUser() }));
vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));
vi.mock("@/lib/org-context", () => ({ resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args) }));
vi.mock("@/lib/drizzle", () => ({ db: { query: mockDbQuery, update: mockDbUpdate } }));
vi.mock("@/lib/casl/build-ability", () => ({ buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args) }));

import { requirePortalAuth } from "./portal";

describe("requirePortalAuth", () => {
  const fakeAbility = { rules: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    mockBuildOrgAbility.mockReturnValue(fakeAbility);
    mockDbQuery.orgAbilities.findMany.mockResolvedValue([]);
  });

  it("resolves org from hostname and finds profile by clerkUserId", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.clerkUserId).toBe("clerk-user-1");
    expect(result.role).toBe("member");
    expect(result.email).toBe("test@example.com");
  });

  it("surfaces organizations.features through the auth context", async () => {
    // PortalLayout depends on this property to wire FeaturesProvider —
    // regression here would silently disable per-org feature toggles for
    // every client component using <FeatureGate>.
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({
      id: "org-1",
      slug: "waffles",
      name: "Waffles",
      features: { InventoryManagement: true, BudgetManagement: false },
    });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.features).toEqual({ InventoryManagement: true, BudgetManagement: false });
  });

  it("normalizes malformed features jsonb to null so callers can't crash", async () => {
    // org.features is `unknown` per Drizzle — a stray non-object scalar
    // would crash `flag in features` in every downstream consumer. The
    // auth-layer guard absorbs this once so layouts don't have to re-validate.
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({
      id: "org-1",
      slug: "waffles",
      name: "Waffles",
      features: "garbage-string", // malformed: not a Record
    });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.features).toBeNull();
  });

  it("throws AuthError when no userId from Clerk", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError when no x-org-host header", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError when org not found for hostname", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("matches profile by email when clerkUserId not found (invite path)", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // First call: no profile by clerkUserId; second call (by email): found
    mockDbQuery.profiles.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "profile-2",
      email: "invited@example.com",
      role: "member",
      clerkUserId: null,
    });
    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "invited@example.com" }],
    });

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-2");
    expect(result.email).toBe("invited@example.com");
    expect(mockDbUpdate).toHaveBeenCalled();
    expect(mockDbSet).toHaveBeenCalledWith({ clerkUserId: "clerk-user-1" });
  });

  it("throws AuthError when no profile and Clerk user has no email addresses", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue(null); // No profile by clerkUserId
    mockCurrentUser.mockResolvedValue({ emailAddresses: [] }); // No email addresses

    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("defaults to 'member' role when profile.role is null", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: null,
      clerkUserId: "clerk-user-1",
    });

    const result = await requirePortalAuth();
    expect(result.role).toBeNull();
    // buildOrgAbility should be called with "member" fallback
    expect(mockBuildOrgAbility).toHaveBeenCalledWith("member", expect.any(Array));
  });

  it("passes inverted rule property to buildOrgAbility", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "admin",
      clerkUserId: "clerk-user-1",
    });
    mockDbQuery.orgAbilities.findMany.mockResolvedValue([
      { action: "manage", subject: "all", conditions: null, inverted: true },
      { action: "read", subject: "Profile", conditions: { orgId: "org-1" }, inverted: null },
    ]);

    await requirePortalAuth();
    expect(mockBuildOrgAbility).toHaveBeenCalledWith("admin", [
      { action: "manage", subject: "all", conditions: null, inverted: true },
      { action: "read", subject: "Profile", conditions: { orgId: "org-1" }, inverted: undefined },
    ]);
  });

  it("skips clerkUserId backfill when matched profile already has clerkUserId", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // No match by clerkUserId, then match by email with existing clerkUserId
    mockDbQuery.profiles.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "profile-2",
      email: "invited@example.com",
      role: "member",
      clerkUserId: "already-set",
    });
    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "invited@example.com" }],
    });

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-2");
    // Should NOT update since clerkUserId is already set
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it("handles currentUser returning null", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue(null);
    mockCurrentUser.mockResolvedValue(null);

    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("tries multiple email addresses until a match is found", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null) // No match by clerkUserId
      .mockResolvedValueOnce(null) // First email doesn't match
      .mockResolvedValueOnce({
        id: "profile-3",
        email: "second@example.com",
        role: "member",
        clerkUserId: null,
      }); // Second email matches
    mockCurrentUser.mockResolvedValue({
      emailAddresses: [{ emailAddress: "first@example.com" }, { emailAddress: "second@example.com" }],
    });

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-3");
    expect(mockDbUpdate).toHaveBeenCalled();
  });
});
