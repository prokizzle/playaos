import { beforeEach, describe, expect, it, vi } from "vitest";

const { txSelectQueue, txExecute, txUpdateWhere, dbTransaction } = vi.hoisted(() => {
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
  };
});

vi.mock("./client", () => ({
  dbAdmin: {
    transaction: dbTransaction,
  },
}));

const { activateAdminInvitesForSupabaseUser } = await import("./admin-invites");

describe("activateAdminInvitesForSupabaseUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txSelectQueue.value = [];
    txExecute.mockResolvedValue([{ id: "org-1" }]);
    txUpdateWhere.mockResolvedValue(undefined);
  });

  it("does nothing when the user has no pending admin invites", async () => {
    txSelectQueue.value = [[]];

    const result = await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" });

    expect(result).toEqual([]);
    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txExecute).not.toHaveBeenCalled();
  });

  it("locks the org inside one transaction before activating", async () => {
    txSelectQueue.value = [[{ orgId: "org-1" }], [{ profileId: "profile-1", orgId: "org-1" }]];

    const result = await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" });

    expect(result).toEqual([{ profileId: "profile-1", orgId: "org-1" }]);
    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txExecute).toHaveBeenCalledOnce();
    expect(txUpdateWhere).toHaveBeenCalled();
  });

  it("scopes activation to one org when orgId is supplied", async () => {
    txSelectQueue.value = [[{ orgId: "org-1" }], [{ profileId: "profile-1", orgId: "org-1" }]];

    await activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1", orgId: "org-1" });

    expect(txSelectQueue.value).toEqual([]);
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

  it("uses a single transaction for multiple orgs so a later failure rolls back all activations", async () => {
    txSelectQueue.value = [
      [{ orgId: "org-2" }, { orgId: "org-1" }],
      [{ profileId: "profile-1", orgId: "org-1" }],
      [{ profileId: "profile-2", orgId: "org-2" }],
    ];
    txExecute.mockResolvedValueOnce([{ id: "org-1" }]).mockResolvedValueOnce([]);

    await expect(activateAdminInvitesForSupabaseUser({ supabaseUserId: "supa-1" })).rejects.toThrow(
      "Organization not found: org-2",
    );

    expect(dbTransaction).toHaveBeenCalledOnce();
    expect(txUpdateWhere).toHaveBeenCalledOnce();
  });
});
