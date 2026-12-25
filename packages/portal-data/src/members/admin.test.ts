import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const supa = vi.hoisted(() => ({ createUser: vi.fn(), deleteUser: vi.fn() }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ auth: { admin: { createUser: supa.createUser, deleteUser: supa.deleteUser } } }),
}));
vi.mock("@playa-os/portal-infra/supabase/admin", () => ({
  buildSupabaseUserMetadata: () => ({}),
  isDuplicateSupabaseUserError: (e: { message?: string } | null) => Boolean(e?.message?.includes("already")),
}));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return {
    checkPlanLimit: (...a: unknown[]) => planLimit.check(...a),
    PlanLimitError,
  };
});
vi.mock("@playa-os/db/profile-status", () => ({
  isActiveProfileStatus: () => true,
  isActiveAdminProfileStatus: () => true,
}));

import { PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";

import { createMemberForOrg, deactivateMemberForOrg, updateMemberForOrg } from "./admin";

function createDb(opts: { insertReturns?: Array<{ id: string }> }) {
  return {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({ returning: () => Promise.resolve(opts.insertReturns ?? [{ id: "p1" }]) }),
      }),
    }),
  } as never;
}
function rwDb(opts: { existing?: Record<string, unknown> }) {
  return {
    query: { profiles: { findFirst: () => Promise.resolve(opts.existing) } },
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  } as never;
}

const actor = { orgId: "org-1", actorProfileId: "admin-1", actorRole: "admin" } as const;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createMemberForOrg", () => {
  it("creates a supabase user + profile and returns a profileId", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: { user: { id: "su-1" } }, error: null });
    const res = await createMemberForOrg({
      db: createDb({ insertReturns: [{ id: "p1" }] }),
      ...actor,
      firstName: "A",
      lastName: "B",
      email: "a@e.com",
    });
    // profileId is a server-generated UUID, not the insert's returned id.
    expect(res.ok).toBe(true);
    if (res.ok) expect(typeof res.value.profileId).toBe("string");
    expect(supa.createUser).toHaveBeenCalled();
  });

  it("returns plan_limit when the cap is hit (before any auth write)", async () => {
    planLimit.check.mockRejectedValue(
      new PlanLimitError({ limitName: "members", currentCount: 50, maxAllowed: 50, planName: "Camp" }),
    );
    const res = await createMemberForOrg({
      db: createDb({}),
      ...actor,
      firstName: "A",
      lastName: "B",
      email: "a@e.com",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("plan_limit");
    expect(supa.createUser).not.toHaveBeenCalled();
  });

  it("returns conflict and rolls back the supabase user when the profile insert conflicts", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: { user: { id: "su-1" } }, error: null });
    supa.deleteUser.mockResolvedValue({ error: null });
    const res = await createMemberForOrg({
      db: createDb({ insertReturns: [] }),
      ...actor,
      firstName: "A",
      lastName: "B",
      email: "a@e.com",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
    expect(supa.deleteUser).toHaveBeenCalledWith("su-1");
  });

  it("returns conflict (no rollback) when Supabase reports a duplicate user", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: {}, error: { message: "a user with this email already exists" } });
    const res = await createMemberForOrg({
      db: createDb({ insertReturns: [{ id: "p1" }] }),
      ...actor,
      firstName: "A",
      lastName: "B",
      email: "a@e.com",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
    // The auth user was never created, so no rollback delete is attempted.
    expect(supa.deleteUser).not.toHaveBeenCalled();
  });

  it("returns validation for an invalid role", async () => {
    const res = await createMemberForOrg({
      db: createDb({}),
      ...actor,
      firstName: "A",
      lastName: "B",
      email: "a@e.com",
      role: "owner" as never,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("createMemberForOrg actor role (API-01/02)", () => {
  const base = { firstName: "A", lastName: "B", email: "a@e.com" };

  it.each(["admin", "super_admin"] as const)("forbids a plain admin from creating a %s", async (role) => {
    const res = await createMemberForOrg({ db: createDb({}), ...actor, ...base, role });
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
    expect(supa.createUser).not.toHaveBeenCalled();
  });

  it("fails closed when the actor role is omitted for an admin role", async () => {
    const res = await createMemberForOrg({
      db: createDb({}),
      orgId: "org-1",
      actorProfileId: "x",
      ...base,
      role: "admin",
    });
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("lets a super_admin create an admin", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: { user: { id: "su-1" } }, error: null });
    const res = await createMemberForOrg({
      db: createDb({}),
      ...actor,
      actorRole: "super_admin",
      ...base,
      role: "admin",
    });
    expect(res.ok).toBe(true);
  });
});

describe("updateMemberForOrg", () => {
  it("returns not_found when the member is missing in the org", async () => {
    const res = await updateMemberForOrg({
      db: rwDb({ existing: undefined }),
      ...actor,
      profileId: "p1",
      firstName: "X",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("updates and returns profileId", async () => {
    const res = await updateMemberForOrg({
      db: rwDb({ existing: { id: "p1" } }),
      ...actor,
      profileId: "p1",
      firstName: "X",
    });
    expect(res).toEqual({ ok: true, value: { profileId: "p1" } });
  });
});

describe("deactivateMemberForOrg", () => {
  it("returns not_found when missing", async () => {
    const res = await deactivateMemberForOrg({ db: rwDb({ existing: undefined }), ...actor, profileId: "p1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it.each(["admin", "super_admin"])("forbids a plain admin from deactivating a %s", async (role) => {
    const res = await deactivateMemberForOrg({
      db: rwDb({ existing: { status: "active", role } }),
      ...actor,
      profileId: "p1",
    });
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("lets a super_admin deactivate an admin", async () => {
    const res = await deactivateMemberForOrg({
      db: rwDb({ existing: { status: "active", role: "admin" } }),
      ...actor,
      actorRole: "super_admin",
      profileId: "p1",
    });
    expect(res.ok).toBe(true);
  });

  it("soft-deactivates an active member", async () => {
    const res = await deactivateMemberForOrg({
      db: rwDb({ existing: { status: "active" } }),
      ...actor,
      profileId: "p1",
    });
    expect(res).toEqual({ ok: true, value: { profileId: "p1", status: "inactive" } });
  });
});
