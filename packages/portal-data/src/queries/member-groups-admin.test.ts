import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockProfileFindFirst,
  mockGroupFindFirst,
  mockGroupMemberFindFirst,
  mockTxInsert,
  mockTxUpdate,
  mockUpdate,
  mockTransaction,
  mockTxWhere,
} = vi.hoisted(() => ({
  mockProfileFindFirst: vi.fn(),
  mockGroupFindFirst: vi.fn(),
  mockGroupMemberFindFirst: vi.fn(),
  mockTxInsert: vi.fn(),
  mockTxUpdate: vi.fn(),
  mockUpdate: vi.fn(),
  mockTransaction: vi.fn(),
  mockTxWhere: vi.fn(),
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: {
    __table: "profiles",
    id: "p.id",
    orgId: "p.org_id",
    name: "p.name",
    firstName: "p.first",
    lastName: "p.last",
    email: "p.email",
    status: "p.status",
  },
  memberGroups: {
    __table: "member_groups",
    id: "g.id",
    orgId: "g.org_id",
    name: "g.name",
    leaderProfileId: "g.leader",
    createdAt: "g.created_at",
    updatedAt: "g.updated_at",
  },
  memberGroupMembers: {
    __table: "member_group_members",
    id: "m.id",
    orgId: "m.org_id",
    groupId: "m.group_id",
    profileId: "m.profile_id",
    role: "m.role",
    status: "m.status",
    updatedAt: "m.updated_at",
  },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockProfileFindFirst },
      memberGroups: { findFirst: mockGroupFindFirst },
      memberGroupMembers: { findFirst: mockGroupMemberFindFirst },
    },
    update: (table: { __table?: string }) => ({
      set: (values: unknown) => {
        mockUpdate(table.__table, values);
        return { where: () => Promise.resolve(undefined) };
      },
    }),
    transaction: (fn: (tx: unknown) => unknown) => {
      mockTransaction(); // may throw to simulate a DB error
      const tx = {
        insert: (table: { __table?: string }) => ({
          values: (values: unknown) => {
            mockTxInsert(table.__table, values);
            return { returning: () => Promise.resolve([{ id: "group-1" }]) };
          },
        }),
        update: (table: { __table?: string }) => ({
          set: (values: unknown) => {
            mockTxUpdate(table.__table, values);
            return {
              where: (clause: unknown) => {
                mockTxWhere(JSON.stringify(clause));
                return Promise.resolve(undefined);
              },
            };
          },
        }),
      };
      return fn(tx);
    },
  },
}));

vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),

  isUniqueViolation: (e: unknown) => (e as { code?: string })?.code === "23505",
}));

vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
  ValidationError: class ValidationError extends Error {},
}));

import { createGroupWithLeader, renameGroup, transferGroupLeadership } from "./member-groups-admin";

beforeEach(() => {
  vi.clearAllMocks();
  mockProfileFindFirst.mockResolvedValue({ id: "leader-1", email: "leader@example.com" });
  mockGroupFindFirst.mockResolvedValue({ id: "group-1", orgId: "org-1" });
  mockGroupMemberFindFirst.mockResolvedValue(undefined);
});

describe("createGroupWithLeader", () => {
  it("writes the group AND the leader membership in ONE transaction", async () => {
    // Writing only the group would produce a leaderless group: authorization
    // resolves leadership from the membership row, never from the pointer.
    const result = await createGroupWithLeader({ orgId: "org-1", name: "RV Crew", leaderProfileId: "leader-1" });

    expect(result).toEqual({ id: "group-1" });
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTxInsert).toHaveBeenCalledTimes(2);
    expect(mockTxInsert).toHaveBeenNthCalledWith(
      1,
      "member_groups",
      expect.objectContaining({ orgId: "org-1", name: "RV Crew" }),
    );
    expect(mockTxInsert).toHaveBeenNthCalledWith(
      2,
      "member_group_members",
      expect.objectContaining({ profileId: "leader-1", role: "leader", status: "active", orgId: "org-1" }),
    );
  });

  it("rejects a leader from another org before writing anything", async () => {
    mockProfileFindFirst.mockResolvedValue(undefined);

    await expect(createGroupWithLeader({ orgId: "org-1", name: "Crew", leaderProfileId: "outsider" })).rejects.toThrow(
      /isn't in this camp/,
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects a leader who is already in another group (one active membership per org)", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({ id: "existing" });

    await expect(createGroupWithLeader({ orgId: "org-1", name: "Crew", leaderProfileId: "leader-1" })).rejects.toThrow(
      /already in another group/,
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("translates a concurrent-create unique violation into the same conflict error", async () => {
    // The pre-check is a read outside the transaction, so it is TOCTOU: two
    // concurrent creates naming the same leader both pass it. The partial unique
    // index is the authoritative guard and its 23505 must surface as the real
    // reason, not a generic failure.
    mockTransaction.mockImplementationOnce(() => {
      throw Object.assign(new Error("duplicate key value"), { code: "23505" });
    });

    await expect(createGroupWithLeader({ orgId: "org-1", name: "Crew", leaderProfileId: "leader-1" })).rejects.toThrow(
      /already in another group/,
    );
  });

  it("does not swallow unrelated database errors", async () => {
    mockTransaction.mockImplementationOnce(() => {
      throw Object.assign(new Error("connection reset"), { code: "08006" });
    });

    await expect(createGroupWithLeader({ orgId: "org-1", name: "Crew", leaderProfileId: "leader-1" })).rejects.toThrow(
      /connection reset/,
    );
  });

  it("requires a non-blank name", async () => {
    await expect(createGroupWithLeader({ orgId: "org-1", name: "   ", leaderProfileId: "leader-1" })).rejects.toThrow(
      /name is required/i,
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});

describe("renameGroup", () => {
  it("renames an org-scoped group", async () => {
    await renameGroup("group-1", "org-1", "  New Name  ");
    expect(mockUpdate).toHaveBeenCalledWith("member_groups", expect.objectContaining({ name: "New Name" }));
  });

  it("rejects a group from another org", async () => {
    mockGroupFindFirst.mockResolvedValue(undefined);
    await expect(renameGroup("group-x", "org-1", "Name")).rejects.toThrow(/group/i);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("transferGroupLeadership", () => {
  it("demotes the old leader and promotes the new one in ONE transaction", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-2", role: "member" });

    await transferGroupLeadership("group-1", "org-1", "member-2");

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    // demote others → promote target → sync the display pointer
    expect(mockTxUpdate).toHaveBeenNthCalledWith(
      1,
      "member_group_members",
      expect.objectContaining({ role: "member" }),
    );
    expect(mockTxUpdate).toHaveBeenNthCalledWith(
      2,
      "member_group_members",
      expect.objectContaining({ role: "leader" }),
    );
    expect(mockTxUpdate).toHaveBeenNthCalledWith(
      3,
      "member_groups",
      expect.objectContaining({ leaderProfileId: "member-2" }),
    );
  });

  it("scopes BOTH role updates to active memberships", async () => {
    // The target is read before the transaction. Without a status predicate on the
    // promotion, a membership declined in between would be promoted to leader —
    // inert today, but a real leader if that row were ever reactivated. The
    // demotion is scoped too so historical rows are left as history.
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-2", role: "member" });

    await transferGroupLeadership("group-1", "org-1", "member-2");

    const membershipWheres = mockTxWhere.mock.calls.slice(0, 2).map((c) => c[0] as string);
    for (const where of membershipWheres) {
      expect(where).toContain("active");
    }
  });

  it("rejects promoting someone who is not an active member of the group", async () => {
    mockGroupMemberFindFirst.mockResolvedValue(undefined);

    await expect(transferGroupLeadership("group-1", "org-1", "outsider")).rejects.toThrow(
      /must already be an active member/,
    );
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("is a no-op when the target already leads the group", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-1", role: "leader" });

    await transferGroupLeadership("group-1", "org-1", "leader-1");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects a new leader from another org", async () => {
    mockProfileFindFirst.mockResolvedValue(undefined);

    await expect(transferGroupLeadership("group-1", "org-1", "outsider")).rejects.toThrow(/isn't in this camp/);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
