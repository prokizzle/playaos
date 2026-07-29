import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateGroupWithLeader, mockRenameGroup, mockTransferGroupLeadership, mockInvalidate } = vi.hoisted(() => ({
  mockCreateGroupWithLeader: vi.fn(),
  mockRenameGroup: vi.fn(),
  mockTransferGroupLeadership: vi.fn(),
  mockInvalidate: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => {
  const ctx = {
    orgId: "org-1",
    profileId: "admin-1",
    userId: "admin-1",
    supabaseUserId: "sb-1",
    role: "admin",
    email: "admin@example.com",
  };
  return {
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
  };
});

vi.mock("@playa-os/portal-data/queries/member-groups-admin", () => ({
  createGroupWithLeader: mockCreateGroupWithLeader,
  renameGroup: mockRenameGroup,
  transferGroupLeadership: mockTransferGroupLeadership,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberGroup: mockInvalidate } }));

import { createMemberGroupAction, renameMemberGroupAction, transferMemberGroupLeadershipAction } from "./actions";

const LEADER = "11111111-1111-4111-8111-111111111111";
const GROUP = "22222222-2222-4222-8222-222222222222";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateGroupWithLeader.mockResolvedValue({ id: GROUP });
  mockRenameGroup.mockResolvedValue(undefined);
  mockTransferGroupLeadership.mockResolvedValue(undefined);
});

describe("createMemberGroupAction", () => {
  it("creates the group with the org from the session, never the form", async () => {
    // A crafted org_id in the form must be ignored — org comes from requireAdminContext.
    const result = await createMemberGroupAction(
      form({ name: "RV Crew", leader_profile_id: LEADER, org_id: "attacker" }),
    );

    expect(result.success).toBe(true);
    expect(mockCreateGroupWithLeader).toHaveBeenCalledWith({
      orgId: "org-1",
      name: "RV Crew",
      leaderProfileId: LEADER,
    });
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("rejects a blank name without calling the domain fn", async () => {
    const result = await createMemberGroupAction(form({ name: "   ", leader_profile_id: LEADER }));

    expect(result.success).toBe(false);
    expect(mockCreateGroupWithLeader).not.toHaveBeenCalled();
  });

  it("rejects a non-UUID leader id", async () => {
    const result = await createMemberGroupAction(form({ name: "Crew", leader_profile_id: "not-a-uuid" }));

    expect(result.success).toBe(false);
    expect(mockCreateGroupWithLeader).not.toHaveBeenCalled();
  });

  it("surfaces a conflict from the domain layer as a user-safe failure", async () => {
    const { ConflictError } = await import("@playa-os/portal-infra/errors/errors");
    mockCreateGroupWithLeader.mockRejectedValue(new ConflictError("That member is already in another group."));

    const result = await createMemberGroupAction(form({ name: "Crew", leader_profile_id: LEADER }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toMatch(/already in another group/);
    expect(mockInvalidate).not.toHaveBeenCalled();
  });
});

describe("renameMemberGroupAction", () => {
  it("renames using the session org", async () => {
    const result = await renameMemberGroupAction(form({ group_id: GROUP, name: "New Name" }));

    expect(result.success).toBe(true);
    expect(mockRenameGroup).toHaveBeenCalledWith(GROUP, "org-1", "New Name");
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("rejects a non-UUID group id", async () => {
    const result = await renameMemberGroupAction(form({ group_id: "nope", name: "New Name" }));

    expect(result.success).toBe(false);
    expect(mockRenameGroup).not.toHaveBeenCalled();
  });
});

describe("transferMemberGroupLeadershipAction", () => {
  it("transfers using the session org", async () => {
    const result = await transferMemberGroupLeadershipAction(form({ group_id: GROUP, new_leader_profile_id: LEADER }));

    expect(result.success).toBe(true);
    expect(mockTransferGroupLeadership).toHaveBeenCalledWith(GROUP, "org-1", LEADER);
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("rejects a missing new leader", async () => {
    const result = await transferMemberGroupLeadershipAction(form({ group_id: GROUP }));

    expect(result.success).toBe(false);
    expect(mockTransferGroupLeadership).not.toHaveBeenCalled();
  });
});
