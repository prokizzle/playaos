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

  // Leadership is resolved from an ACTIVE role='leader' membership row (first
  // memberGroupMembers.findFirst), NOT the denormalized member_groups pointer.
  // The primitive resolves the leader's group via an active role='leader'
  // membership row (memberGroupMembers.findFirst) THEN org-verifies the group by
  // loading member_groups by (id, orgId) (memberGroups.findFirst), then checks
  // the target membership (memberGroupMembers.findFirst again).
  describe("assertLeadsGroupContaining (security primitive)", () => {
    it("returns the groupId when the leader leads an in-org group the target is an active member of", async () => {
      mockGroupMemberFindFirst
        .mockResolvedValueOnce({ groupId: "group-1" }) // leader's active leader-membership
        .mockResolvedValueOnce({ id: "m-1", profileId: "member-1", status: "active" }); // target membership
      mockGroupFindFirst.mockResolvedValueOnce({ id: "group-1", orgId: "org-1" }); // group is in org-1

      await expect(assertLeadsGroupContaining("leader-1", "member-1", "org-1")).resolves.toBe("group-1");
    });

    it("throws ForbiddenError when the actor has no active leader membership", async () => {
      mockGroupMemberFindFirst.mockResolvedValueOnce(undefined); // no leader row → not a leader

      await expect(assertLeadsGroupContaining("not-a-leader", "member-1", "org-1")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      // No group resolved → never loads the group or checks the target.
      expect(mockGroupMemberFindFirst).toHaveBeenCalledTimes(1);
      expect(mockGroupFindFirst).not.toHaveBeenCalled();
    });

    it("throws ForbiddenError when the resolved group is not in the requested org (cross-org guard)", async () => {
      // A leader-membership row exists, but the group it points at isn't in org-1
      // (member_group_members.group_id is FK'd to id only, not (org_id, id)) —
      // the group load by (id, orgId) returns null, so access is denied.
      mockGroupMemberFindFirst.mockResolvedValueOnce({ groupId: "group-x" });
      mockGroupFindFirst.mockResolvedValueOnce(undefined);

      await expect(assertLeadsGroupContaining("leader-1", "member-1", "org-1")).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("throws ForbiddenError when the target is not an active member of the leader's group", async () => {
      mockGroupMemberFindFirst
        .mockResolvedValueOnce({ groupId: "group-1" }) // leader resolves
        .mockResolvedValueOnce(undefined); // target not in this group (or not active)
      mockGroupFindFirst.mockResolvedValueOnce({ id: "group-1", orgId: "org-1" });

      await expect(assertLeadsGroupContaining("leader-1", "outsider-1", "org-1")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it("does NOT trust a stale member_groups.leader_profile_id pointer", async () => {
      // Absent an active leader membership row, the primitive denies regardless of
      // any group's denormalized leader_profile_id pointer.
      mockGroupMemberFindFirst.mockResolvedValueOnce(undefined);
      await expect(assertLeadsGroupContaining("stale-leader", "member-1", "org-1")).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  describe("getLeadGroup", () => {
    it("resolves the group via the active leader membership, or null", async () => {
      mockGroupMemberFindFirst.mockResolvedValueOnce({ groupId: "group-1" });
      mockGroupFindFirst.mockResolvedValue({ id: "group-1", leaderProfileId: "leader-1", orgId: "org-1" });
      await expect(getLeadGroup("leader-1", "org-1")).resolves.toMatchObject({ id: "group-1" });

      mockGroupMemberFindFirst.mockResolvedValueOnce(undefined);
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
