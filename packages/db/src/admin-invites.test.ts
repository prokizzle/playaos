import { beforeEach, describe, expect, it, vi } from "vitest";

const { txSelectQueue, txExecute, txUpdateWhere, tx, dbTransaction, checkPlanLimit } = vi.hoisted(() => {
  const txSelectQueue = { value: [] as unknown[][] };
  const txExecute = vi.fn();
  const txUpdateWhere = vi.fn();

  function makeSelectChain() {
    const rows = txSelectQueue.value.shift() ?? [];
    const chain = {
      from: vi.fn(() => chain),
      where: vi.fn(async () => rows),
    };
    return chain;
  }

  const tx = {
    execute: txExecute,
    select: vi.fn(() => makeSelectChain()),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: txUpdateWhere })),
    })),
  };

  return {
    txSelectQueue,
    txExecute,
    txUpdateWhere,
    tx,
    dbTransaction: vi.fn(async (action: (t: typeof tx) => Promise<unknown>) => action(tx)),
    checkPlanLimit: vi.fn(),
  };
});

vi.mock("./client", () => ({
  dbAdmin: {
    transaction: dbTransaction,
  },
}));

vi.mock("./plan-limits", () => ({
  checkPlanLimit,
}));

const { activateAdminInvitesForSupabaseUser } = await import("./admin-invites");

describe("activateAdminInvitesForSupabaseUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txSelectQueue.value = [];
    txExecute.mockResolvedValue([{ id: "org-1" }]);
    txUpdateWhere.mockResolvedValue(undefined);
    checkPlanLimit.mockResolvedValue(undefined);
  });

  it("does nothing when the user has no pending admin invites", async () => {
    txSelectQueue.value = [[]];

    const result = await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" });

    expect(result).toEqual([]);
    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txExecute).not.toHaveBeenCalled();
    expect(checkPlanLimit).not.toHaveBeenCalled();
  });

  it("checks member and admin caps inside one transaction before activating", async () => {
    txSelectQueue.value = [[{ orgId: "org-1" }], [{ profileId: "profile-1", orgId: "org-1" }]];

    const result = await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" });

    expect(result).toEqual([{ profileId: "profile-1", orgId: "org-1" }]);
    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txExecute).toHaveBeenCalledOnce();
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "members", tx);
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", tx);
    expect(txUpdateWhere).toHaveBeenCalled();
  });

  it("scopes activation to one org when orgId is supplied", async () => {
    txSelectQueue.value = [[{ orgId: "org-1" }], [{ profileId: "profile-1", orgId: "org-1" }]];

    await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1", orgId: "org-1" });

    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "members", tx);
    expect(checkPlanLimit).toHaveBeenCalledWith("org-1", "admins", tx);
    expect(txExecute).toHaveBeenCalledOnce();
  });

  it("deduplicates org locks when a user has multiple pending invites in the same org", async () => {
    txSelectQueue.value = [
      [{ orgId: "org-1" }, { orgId: "org-1" }],
      [
        { profileId: "profile-1", orgId: "org-1" },
        { profileId: "profile-2", orgId: "org-1" },
      ],
    ];

    await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" });

    expect(txExecute).toHaveBeenCalledTimes(1);
  });

  it("uses a single transaction for multiple orgs so plan-limit errors roll back all activations", async () => {
    txSelectQueue.value = [
      [{ orgId: "org-2" }, { orgId: "org-1" }],
      [{ profileId: "profile-1", orgId: "org-1" }],
      [{ profileId: "profile-2", orgId: "org-2" }],
    ];
    checkPlanLimit.mockRejectedValueOnce(new Error("Your Free plan allows 10 members"));

    await expect(activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" })).rejects.toThrow(
      "Your Free plan allows 10 members",
    );

    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txUpdateWhere).not.toHaveBeenCalled();
  });
});
