import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGroupFindFirst, mockGroupMemberFindFirst, mockGroupMemberFindMany, mockTxInsert } = vi.hoisted(() => ({
  mockGroupFindFirst: vi.fn(),
  mockGroupMemberFindFirst: vi.fn(),
  mockGroupMemberFindMany: vi.fn(),
  mockTxInsert: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const tx = {
    insert: (table: unknown) => ({
      // Awaitable (real Promise) AND `.returning()`-able so both the
      // `.values().returning()` and the bare `await .values()` paths work.
      values: (vals: unknown) => {
        mockTxInsert(table, vals);
        return Object.assign(Promise.resolve(undefined), {
          returning: () => Promise.resolve([{ id: "group-1" }]),
        });
      },
    }),
  };
  return {
    dbAdmin: {
      query: {
        memberGroups: { findFirst: mockGroupFindFirst },
        memberGroupMembers: { findFirst: mockGroupMemberFindFirst, findMany: mockGroupMemberFindMany },
      },
      transaction: (fn: (t: unknown) => unknown) => fn(tx),
    },
  };
});

import { ForbiddenError } from "@playa-os/portal-infra/errors";

import { assertLeadsGroupContaining, createGroup, getLeadGroup, listGroupMembers } from "./member-groups";

describe("member-groups queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("assertLeadsGroupContaining (security primitive)", () => {
    it("returns the groupId when the leader leads a group the target is an active member of", async () => {
      mockGroupFindFirst.mockResolvedValue({ id: "group-1", leaderProfileId: "leader-1", orgId: "org-1" });
      mockGroupMemberFindFirst.mockResolvedValue({ id: "m-1", profileId: "member-1", status: "active" });

      await expect(assertLeadsGroupContaining("leader-1", "member-1", "org-1")).resolves.toBe("group-1");
    });

    it("throws ForbiddenError when the actor leads no group", async () => {
      mockGroupFindFirst.mockResolvedValue(undefined);

      await expect(assertLeadsGroupContaining("not-a-leader", "member-1", "org-1")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      // Must not even check membership if there's no led group.
      expect(mockGroupMemberFindFirst).not.toHaveBeenCalled();
    });

    it("throws ForbiddenError when the target is not an active member of the leader's group", async () => {
      mockGroupFindFirst.mockResolvedValue({ id: "group-1", leaderProfileId: "leader-1", orgId: "org-1" });
      mockGroupMemberFindFirst.mockResolvedValue(undefined); // not in this group (or not active)

      await expect(assertLeadsGroupContaining("leader-1", "outsider-1", "org-1")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  describe("getLeadGroup", () => {
    it("returns the group the profile leads, or null", async () => {
      mockGroupFindFirst.mockResolvedValue({ id: "group-1", leaderProfileId: "leader-1", orgId: "org-1" });
      await expect(getLeadGroup("leader-1", "org-1")).resolves.toMatchObject({ id: "group-1" });

      mockGroupFindFirst.mockResolvedValue(undefined);
      await expect(getLeadGroup("nobody", "org-1")).resolves.toBeNull();
    });
  });

  describe("listGroupMembers", () => {
    it("returns the group's membership rows", async () => {
      mockGroupMemberFindMany.mockResolvedValue([{ profileId: "leader-1", role: "leader", status: "active" }]);
      await expect(listGroupMembers("group-1", "org-1")).resolves.toHaveLength(1);
    });
  });

  describe("createGroup", () => {
    it("inserts the group and an active leader membership atomically", async () => {
      const result = await createGroup({ orgId: "org-1", name: "RV Crew", leaderProfileId: "leader-1" });

      expect(result).toEqual({ id: "group-1" });
      // Two inserts: the group, then the leader's active membership row.
      expect(mockTxInsert).toHaveBeenCalledTimes(2);
      const memberInsert = mockTxInsert.mock.calls[1][1] as Record<string, unknown>;
      expect(memberInsert).toMatchObject({
        orgId: "org-1",
        groupId: "group-1",
        profileId: "leader-1",
        role: "leader",
        status: "active",
      });
    });
  });
});
