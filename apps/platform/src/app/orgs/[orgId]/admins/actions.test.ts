import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  requirePlatformUser,
  requireOrgAccess,
  changeAdminRole,
  removeAdmin,
  inviteAuthAppUser,
  txState,
  tx,
  dbMock,
  dbCalls,
  dbSets,
  activateAdminInvitesForSupabaseUser,
  lockProfilesForDelete,
} = vi.hoisted(() => {
  const txState: { existing: Record<string, unknown> | undefined; updates: unknown[]; inserts: unknown[] } = {
    existing: undefined,
    updates: [],
    inserts: [],
  };
  const selectChain = {
    from: () => selectChain,
    where: () => selectChain,
    limit: async () => (txState.existing ? [txState.existing] : []),
  };
  const tx = {
    select: () => selectChain,
    update: () => ({ set: (vals: unknown) => ({ where: async () => void txState.updates.push(vals) }) }),
    insert: () => ({ values: async (vals: unknown) => void txState.inserts.push(vals) }),
    delete: () => ({ where: async () => undefined }),
  };
  const dbCalls: string[] = [];
  const dbSets: unknown[] = [];
  const dbMock = {
    update: () => ({
      set: (vals: unknown) => ({
        where: async () => {
          dbCalls.push("update");
          dbSets.push(vals);
        },
      }),
    }),
    delete: () => ({ where: async () => void dbCalls.push("delete") }),
    transaction: async (fn: (t: { delete: () => { where: () => Promise<void> } }) => Promise<void>) =>
      fn({ delete: () => ({ where: async () => void dbCalls.push("delete") }) }),
  };
  const lockProfilesForDelete = vi.fn(async () => {
    dbCalls.push("lock");
    return new Set<string>();
  });
  return {
    requirePlatformUser: vi.fn(),
    requireOrgAccess: vi.fn(),
    changeAdminRole: vi.fn(),
    removeAdmin: vi.fn(),
    inviteAuthAppUser: vi.fn(),
    activateAdminInvitesForSupabaseUser: vi.fn(),
    txState,
    tx,
    dbMock,
    dbCalls,
    dbSets,
    lockProfilesForDelete,
  };
});

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("@/lib/auth-app-client", () => ({ inviteAuthAppUser }));
vi.mock("./data", () => ({ changeAdminRole, removeAdmin }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@playa-os/portal-data/members/profile-delete-lock", () => ({ lockProfilesForDelete }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: dbMock,
  activateAdminInvitesForSupabaseUser,
  profiles: { id: "id", email: "email", orgId: "orgId", status: "status", supabaseUserId: "supabaseUserId" },
  runWithCapGate: async (_org: string, _limits: unknown, cb: (t: typeof tx) => Promise<void>) => cb(tx),
  // Mirror @playa-os/db: only approved/active consume a cap (and count as a live membership).
  statusCountsAgainstMemberCap: (s: string) => s === "approved" || s === "active",
  statusCountsAgainstAdminCap: (s: string) => s === "approved" || s === "active",
}));

import { changeAdminRoleAction, inviteAdminAction, removeAdminAction } from "./actions";

const ORG = "00000000-0000-4000-8000-000000000001";
const INVITE = { email: "new@test.com", firstName: "New", lastName: "Admin", role: "admin" as const };

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
  requireOrgAccess.mockResolvedValue({ id: ORG });
  inviteAuthAppUser.mockResolvedValue({ userId: "supa-new", existed: false });
  activateAdminInvitesForSupabaseUser.mockResolvedValue([]);
  txState.existing = undefined;
  txState.updates = [];
  txState.inserts = [];
  dbCalls.length = 0;
  dbSets.length = 0;
});

describe("inviteAdminAction", () => {
  it("inserts a fresh invite_sent profile when no profile exists for the email", async () => {
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: true });
    expect(txState.inserts).toHaveLength(1);
    expect(txState.updates).toHaveLength(0);
    expect(txState.inserts[0]).toMatchObject({ email: INVITE.email, role: "admin", status: "invite_sent", orgId: ORG });
  });

  it("reuses a pending applicant profile in place instead of throwing a conflict", async () => {
    txState.existing = { id: "existing-id", status: "pending", supabaseUserId: null };
    const result = await inviteAdminAction(ORG, { ...INVITE, role: "super_admin" });
    expect(result).toEqual({ success: true });
    // Converted in place — updated, not inserted.
    expect(txState.inserts).toHaveLength(0);
    expect(txState.updates).toHaveLength(1);
    expect(txState.updates[0]).toMatchObject({ role: "super_admin", status: "invite_sent", supabaseUserId: null });
  });

  it("still rejects when an active profile already exists in the org", async () => {
    txState.existing = { id: "existing-id", status: "active", supabaseUserId: "supa-existing" };
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: false, error: "A user with this email already exists in this organization" });
    expect(txState.inserts).toHaveLength(0);
    expect(txState.updates).toHaveLength(0);
  });

  it("links the Supabase user without activating when the account is brand new (set-password step pending)", async () => {
    inviteAuthAppUser.mockResolvedValue({ userId: "supa-new", existed: false });
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: true });
    // New account: keep invite_sent — accept-invite activates it after the password is set.
    expect(dbSets).toHaveLength(1);
    expect(dbSets[0]).toEqual({ supabaseUserId: "supa-new" });
  });

  it("activates immediately when the invitee already had a login (PLA-774: magic link, no password step)", async () => {
    inviteAuthAppUser.mockResolvedValue({ userId: "supa-existing", existed: true });
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: true });
    expect(dbSets).toHaveLength(1);
    expect(dbSets[0]).toEqual({ supabaseUserId: "supa-existing" });
    expect(activateAdminInvitesForSupabaseUser).toHaveBeenCalledWith({ supabaseUserId: "supa-existing", orgId: ORG });
  });

  it("rolls back the profile when existing-user activation fails", async () => {
    inviteAuthAppUser.mockResolvedValue({ userId: "supa-existing", existed: true });
    activateAdminInvitesForSupabaseUser.mockRejectedValue(new Error("Your Free plan allows 5 admin users"));
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: false, error: "Your Free plan allows 5 admin users" });
    expect(dbCalls).toContain("delete");
  });

  it("restores (never deletes) a reused profile when Supabase provisioning fails", async () => {
    txState.existing = {
      id: "existing-id",
      status: "pending",
      role: "applicant",
      firstName: "Nick",
      lastName: "P",
      supabaseUserId: null,
    };
    inviteAuthAppUser.mockRejectedValue(new Error("Auth app user invite failed (502)"));
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: false, error: "Auth app user invite failed (502)" });
    // Rollback must RESTORE the pre-existing applicant row, not delete it.
    expect(dbCalls).toContain("update");
    expect(dbCalls).not.toContain("delete");
  });

  it("deletes a freshly-inserted profile when Supabase provisioning fails", async () => {
    txState.existing = undefined;
    inviteAuthAppUser.mockRejectedValue(new Error("boom"));
    const result = await inviteAdminAction(ORG, INVITE);
    expect(result).toEqual({ success: false, error: "boom" });
    // No pre-existing row to protect — deleting the row we just inserted is correct. It locks the
    // row and its referees first, in one transaction (playa-0i3qp.11.2.48).
    expect(dbCalls).toEqual(["lock", "delete"]);
    expect(lockProfilesForDelete).toHaveBeenCalledWith(expect.anything(), ORG, [expect.any(String)]);
  });
});

describe("changeAdminRoleAction", () => {
  it("passes orgId + caller id to the data lib and returns success", async () => {
    changeAdminRole.mockResolvedValue(undefined);
    const result = await changeAdminRoleAction(ORG, "p2", "admin");
    expect(changeAdminRole).toHaveBeenCalledWith(ORG, "caller-supa", "p2", "admin");
    expect(result).toEqual({ success: true });
  });

  it("returns the error message when the data lib throws (e.g. last super admin)", async () => {
    changeAdminRole.mockRejectedValue(new Error("Cannot remove or demote the last super admin of this organization"));
    const result = await changeAdminRoleAction(ORG, "p2", "member");
    expect(result).toEqual({
      success: false,
      error: "Cannot remove or demote the last super admin of this organization",
    });
  });
});

describe("removeAdminAction", () => {
  it("delegates to removeAdmin with orgId + caller id", async () => {
    removeAdmin.mockResolvedValue(undefined);
    const result = await removeAdminAction(ORG, "p3");
    expect(removeAdmin).toHaveBeenCalledWith(ORG, "caller-supa", "p3");
    expect(result).toEqual({ success: true });
  });

  it("surfaces a lock conflict as a retry message (playa-0i3qp.11.2.48)", async () => {
    const { ConflictError } = await import("@playa-os/portal-infra/errors");
    const message = "A member was referred by this profile while it was being deleted; try again";
    removeAdmin.mockRejectedValue(new ConflictError(message));

    expect(await removeAdminAction(ORG, "p3")).toEqual({ success: false, error: message });
  });
});
