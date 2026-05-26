import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Use vi.hoisted() so variables are available inside vi.mock() factories
const {
  mockGetUser,
  mockHeaders,
  mockResolveOrgFromHost,
  mockDbQuery,
  mockDbUpdate,
  mockDbSet,
  mockDbReturning,
  mockDbInsert,
  mockDbTransaction,
  mockBuildOrgAbility,
} = vi.hoisted(() => {
  const mockDbReturning = vi.fn();
  const mockDbWhere = vi.fn().mockReturnValue({ returning: mockDbReturning });
  const mockDbSet = vi.fn().mockReturnValue({ where: mockDbWhere });
  const mockDbUpdate = vi.fn().mockReturnValue({ set: mockDbSet });
  const mockDbInsert = vi.fn().mockReturnValue({ values: vi.fn().mockReturnValue(undefined) });
  return {
    mockGetUser: vi.fn(),
    mockHeaders: vi.fn(),
    mockResolveOrgFromHost: vi.fn(),
    mockDbQuery: {
      profiles: { findFirst: vi.fn() },
      orgAbilities: { findMany: vi.fn() },
    },
    mockDbUpdate,
    mockDbSet,
    mockDbReturning,
    mockDbInsert,
    mockDbTransaction: vi.fn(),
    mockBuildOrgAbility: vi.fn(),
  };
});

vi.mock("@/lib/supabase-server", () => ({
  createServerSupabaseClient: vi.fn().mockReturnValue({
    auth: { getUser: () => mockGetUser() },
  }),
}));
vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));
vi.mock("@/lib/org-context", () => ({ resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args) }));
vi.mock("@/lib/drizzle", () => ({
  db: { query: mockDbQuery, update: mockDbUpdate, insert: mockDbInsert, transaction: mockDbTransaction },
}));
vi.mock("@/lib/casl/build-ability", () => ({ buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args) }));

import { requirePortalAuth } from "./portal";

const mockTx = { query: mockDbQuery, update: mockDbUpdate, insert: mockDbInsert };

function makeSupabaseUser(id: string, email = "test@example.com", metadata: Record<string, unknown> = {}) {
  return {
    id,
    email,
    user_metadata: metadata,
  };
}

describe("requirePortalAuth", () => {
  const fakeAbility = { rules: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    mockDbTransaction.mockImplementation((fn: (tx: typeof mockTx) => unknown) => fn(mockTx));
    mockBuildOrgAbility.mockReturnValue(fakeAbility);
    mockDbQuery.orgAbilities.findMany.mockResolvedValue([]);
  });

  it("resolves org from hostname and finds profile by supabaseUserId", async () => {
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "supabase-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.supabaseUserId).toBe("supabase-user-1");
    expect(result.clerkUserId).toBe("");
    expect(result.role).toBe("member");
    expect(result.email).toBe("test@example.com");
  });

  it("surfaces organizations.features through the auth context", async () => {
    // PortalLayout depends on this property to wire FeaturesProvider —
    // regression here would silently disable per-org feature toggles for
    // every client component using <FeatureGate>.
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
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
      supabaseUserId: "supabase-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.features).toEqual({ InventoryManagement: true, BudgetManagement: false });
  });

  it("normalizes malformed features jsonb to null so callers can't crash", async () => {
    // org.features is `unknown` per Drizzle — a stray non-object scalar
    // would crash `flag in features` in every downstream consumer. The
    // auth-layer guard absorbs this once so layouts don't have to re-validate.
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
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
      supabaseUserId: "supabase-user-1",
    });

    const result = await requirePortalAuth();

    expect(result.features).toBeNull();
  });

  it("throws AuthError when no Supabase user", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error("no session") });
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError when no x-org-host header", async () => {
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("throws AuthError when org not found for hostname", async () => {
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("matches profile by email when supabaseUserId not found (invite path)", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: makeSupabaseUser("supabase-user-1", "invited@example.com") },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // First call: no profile by supabaseUserId; second call (by email): found
    mockDbQuery.profiles.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "profile-2",
      email: "invited@example.com",
      role: "member",
      supabaseUserId: null,
    });
    mockDbReturning.mockResolvedValueOnce([
      {
        id: "profile-2",
        email: "invited@example.com",
        role: "member",
        supabaseUserId: "supabase-user-1",
      },
    ]);

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-2");
    expect(result.email).toBe("invited@example.com");
    expect(mockDbUpdate).toHaveBeenCalled();
    expect(mockDbSet).toHaveBeenCalledWith({ supabaseUserId: "supabase-user-1" });
  });

  it("throws AuthError when no profile and Supabase user has no email", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: makeSupabaseUser("supabase-user-1", "") },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue(null); // No profile by supabaseUserId

    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("preserves null role in result and passes member fallback to buildOrgAbility", async () => {
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: null,
      supabaseUserId: "supabase-user-1",
    });

    const result = await requirePortalAuth();
    expect(result.role).toBeNull();
    // buildOrgAbility should be called with "member" fallback
    expect(mockBuildOrgAbility).toHaveBeenCalledWith("member", expect.any(Array));
  });

  it("passes inverted rule property to buildOrgAbility", async () => {
    mockGetUser.mockResolvedValue({ data: { user: makeSupabaseUser("supabase-user-1") }, error: null });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "admin",
      supabaseUserId: "supabase-user-1",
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

  it("skips supabaseUserId backfill when matched profile already has supabaseUserId", async () => {
    mockGetUser.mockResolvedValue({
      data: { user: makeSupabaseUser("supabase-user-1", "invited@example.com") },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // No match by supabaseUserId, then match by email with existing supabaseUserId
    mockDbQuery.profiles.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "profile-2",
      email: "invited@example.com",
      role: "member",
      supabaseUserId: "already-set",
    });

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-2");
    // Should NOT update since supabaseUserId is already set
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it("auto-creates applicant profile for new Supabase user", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: makeSupabaseUser("supabase-user-1", "new@example.com", { first_name: "New", last_name: "User" }),
      },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // No match by supabaseUserId or email, then find the newly inserted profile
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null) // No match by supabaseUserId
      .mockResolvedValueOnce(null) // No match by email
      .mockResolvedValueOnce({
        id: "new-profile-1",
        email: "new@example.com",
        role: "applicant",
        supabaseUserId: "supabase-user-1",
      }); // After insert

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("new-profile-1");
    expect(result.role).toBe("applicant");
    expect(mockDbInsert).toHaveBeenCalled();
  });

  it("handles unique-violation race condition when auto-creating profile", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: makeSupabaseUser("supabase-user-1", "new@example.com", { first_name: "New", last_name: "User" }),
      },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null) // No match by supabaseUserId
      .mockResolvedValueOnce(null) // No match by email
      .mockResolvedValueOnce({
        id: "winning-profile-1",
        email: "new@example.com",
        role: "applicant",
        supabaseUserId: "supabase-user-1",
      });
    mockDbInsert.mockImplementationOnce(() => {
      throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    });

    const result = await requirePortalAuth();

    expect(result.profileId).toBe("winning-profile-1");
    expect(mockDbTransaction).toHaveBeenCalledTimes(1);
    expect(mockDbInsert).toHaveBeenCalledTimes(1);
  });

  it("throws AuthError when a unique-violation race re-read cannot find the winning profile", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: makeSupabaseUser("supabase-user-1", "new@example.com", { first_name: "New", last_name: "User" }),
      },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // Insert throws (race), then re-read also fails
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null) // No match by supabaseUserId
      .mockResolvedValueOnce(null) // No match by email
      .mockResolvedValueOnce(null); // Re-read after failed insert also fails
    mockDbInsert.mockImplementation(() => {
      throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
    });

    await expect(requirePortalAuth()).rejects.toThrow(AuthError);
  });

  it("rethrows non-unique profile creation errors without masking the root cause", async () => {
    const checkViolation = Object.assign(new Error("profiles_status_check violated"), { code: "23514" });
    mockGetUser.mockResolvedValue({
      data: {
        user: makeSupabaseUser("supabase-user-1", "new@example.com", { first_name: "New", last_name: "User" }),
      },
      error: null,
    });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null) // No match by supabaseUserId
      .mockResolvedValueOnce(null); // No match by email
    mockDbInsert.mockImplementationOnce(() => {
      throw checkViolation;
    });

    await expect(requirePortalAuth()).rejects.toBe(checkViolation);
  });
});
