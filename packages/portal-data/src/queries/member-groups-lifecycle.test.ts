import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGroupMemberFindFirst, mockUpdateSet, mockAssertLeads, mockGetLeadGroup } = vi.hoisted(() => ({
  mockGroupMemberFindFirst: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockAssertLeads: vi.fn(),
  mockGetLeadGroup: vi.fn(),
}));

vi.mock("@playa-os/db/schema", () => ({
  memberGroupMembers: {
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
    query: { memberGroupMembers: { findFirst: (...a: unknown[]) => mockGroupMemberFindFirst(...a) } },
    update: () => ({
      set: (values: unknown) => {
        mockUpdateSet(values);
        return { where: () => Promise.resolve(undefined) };
      },
    }),
  },
}));

vi.mock("./member-groups", () => ({
  assertLeadsGroupContaining: (...a: unknown[]) => mockAssertLeads(...a),
  getLeadGroup: (...a: unknown[]) => mockGetLeadGroup(...a),
}));

vi.mock("@playa-os/portal-infra/errors", () => ({
  ForbiddenError: class ForbiddenError extends Error {},
  // Mirrors the real class, which formats `resource` into "<resource> not found" — a
  // bare Error subclass would silently change the message the caller sees.
  NotFoundError: class NotFoundError extends Error {
    constructor(resource: string, id?: string) {
      super(id ? `${resource} not found: ${id}` : `${resource} not found`);
    }
  },
}));

import {
  getMemberGroupMembership,
  hasDeclinedGroup,
  leaveGroup,
  removeMemberFromGroup,
} from "./member-groups-lifecycle";

beforeEach(() => {
  vi.clearAllMocks();
  mockAssertLeads.mockResolvedValue("group-1");
});

describe("leaveGroup", () => {
  it("sets the membership to declined rather than deleting it", async () => {
    // The row is history: it records who invited whom, and `declined` has to remain
    // distinguishable from "never added" so a re-add can be refused.
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-1", groupId: "group-1", role: "member" });

    await expect(leaveGroup("member-1", "org-1")).resolves.toEqual({ groupId: "group-1" });
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "declined" }));
  });

  it("refuses to let a LEADER leave, which would orphan the group", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-1", groupId: "group-1", role: "leader" });

    await expect(leaveGroup("leader-1", "org-1")).rejects.toThrow(/Transfer leadership/);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("throws when the member has no active membership", async () => {
    mockGroupMemberFindFirst.mockResolvedValue(undefined);

    await expect(leaveGroup("nobody", "org-1")).rejects.toThrow(/not found/i);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("removeMemberFromGroup", () => {
  it("removes a member of the group the caller leads", async () => {
    await expect(removeMemberFromGroup("leader-1", "member-2", "org-1")).resolves.toEqual({ groupId: "group-1" });

    expect(mockAssertLeads).toHaveBeenCalledWith("leader-1", "member-2", "org-1");
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "declined" }));
  });

  it("runs the leader gate before writing anything", async () => {
    mockAssertLeads.mockRejectedValue(new Error("forbidden"));

    await expect(removeMemberFromGroup("leader-1", "outsider", "org-1")).rejects.toThrow();
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("refuses a leader removing themselves", async () => {
    await expect(removeMemberFromGroup("leader-1", "leader-1", "org-1")).rejects.toThrow(/Transfer leadership/);
    expect(mockAssertLeads).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("getMemberGroupMembership", () => {
  it("returns the membership for a MANAGED member", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({
      id: "m-1",
      groupId: "group-1",
      role: "member",
      status: "active",
      invitedBy: "leader-1",
    });

    await expect(getMemberGroupMembership("member-2", "org-1")).resolves.toMatchObject({ groupId: "group-1" });
  });

  it("returns null for a LEADER — they get the leader view, not the managed one", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({
      id: "m-1",
      groupId: "group-1",
      role: "leader",
      status: "active",
      invitedBy: null,
    });

    await expect(getMemberGroupMembership("leader-1", "org-1")).resolves.toBeNull();
  });

  it("returns null when there is no active membership", async () => {
    mockGroupMemberFindFirst.mockResolvedValue(undefined);

    await expect(getMemberGroupMembership("nobody", "org-1")).resolves.toBeNull();
  });
});

describe("hasDeclinedGroup", () => {
  it("is true when a declined row exists for that group", async () => {
    mockGroupMemberFindFirst.mockResolvedValue({ id: "m-1" });
    await expect(hasDeclinedGroup("member-2", "group-1", "org-1")).resolves.toBe(true);
  });

  it("is false otherwise", async () => {
    mockGroupMemberFindFirst.mockResolvedValue(undefined);
    await expect(hasDeclinedGroup("member-2", "group-1", "org-1")).resolves.toBe(false);
  });
});
