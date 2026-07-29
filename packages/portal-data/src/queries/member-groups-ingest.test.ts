import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetLeadGroup,
  mockHasDeclined,
  mockGetProfileByEmail,
  mockCreateMember,
  mockActiveFindFirst,
  mockInsertValues,
  mockOnConflict,
  mockUpsertReturning,
} = vi.hoisted(() => ({
  mockGetLeadGroup: vi.fn(),
  mockHasDeclined: vi.fn(),
  mockGetProfileByEmail: vi.fn(),
  mockCreateMember: vi.fn(),
  mockActiveFindFirst: vi.fn(),
  mockInsertValues: vi.fn(),
  mockOnConflict: vi.fn(),
  mockUpsertReturning: vi.fn(),
}));

vi.mock("./member-groups", () => ({ getLeadGroup: mockGetLeadGroup }));
vi.mock("./member-groups-lifecycle", () => ({ hasDeclinedGroup: (...a: unknown[]) => mockHasDeclined(...a) }));
vi.mock("./profiles", () => ({ getProfileByEmail: mockGetProfileByEmail }));
vi.mock("../members/admin", () => ({ createMemberForOrg: mockCreateMember }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { memberGroupMembers: { findFirst: mockActiveFindFirst } },
    insert: () => ({
      values: (vals: unknown) => {
        mockInsertValues(vals);
        return {
          onConflictDoUpdate: (cfg: unknown) => {
            mockOnConflict(cfg);
            // The real statement RETURNS nothing when setWhere excludes the row (a
            // declined membership), so the mock has to be able to model both outcomes —
            // otherwise the atomic guard is untestable.
            return { returning: () => Promise.resolve(mockUpsertReturning()) };
          },
        };
      },
    }),
  },
}));

import { addMemberToGroup } from "./member-groups-ingest";

const NEW_INPUT = {
  orgId: "org-1",
  leaderProfileId: "leader-1",
  email: "crew@example.com",
  firstName: "Crew",
  lastName: "Member",
};

describe("addMemberToGroup (leader ingest)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasDeclined.mockResolvedValue(false);
    mockUpsertReturning.mockReturnValue([{ id: "membership-1" }]);
    mockGetLeadGroup.mockResolvedValue({ id: "group-1", orgId: "org-1" });
    mockGetProfileByEmail.mockResolvedValue(undefined);
    mockActiveFindFirst.mockResolvedValue(undefined);
    mockCreateMember.mockResolvedValue({ ok: true, value: { profileId: "new-1" } });
  });

  it("rejects when the actor leads no group", async () => {
    mockGetLeadGroup.mockResolvedValue(null);

    const res = await addMemberToGroup(NEW_INPUT);

    expect(res.ok).toBe(false);
    expect(mockCreateMember).not.toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("creates a cap-free (registered) member and links them, flagging created:true", async () => {
    const res = await addMemberToGroup(NEW_INPUT);

    expect(mockCreateMember).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", email: "crew@example.com", role: "member", status: "registered" }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        groupId: "group-1",
        profileId: "new-1",
        role: "member",
        invitedBy: "leader-1",
        status: "active",
      }),
    );
    expect(res).toEqual({ ok: true, value: { profileId: "new-1", groupId: "group-1", created: true } });
  });

  it("links an existing org member without creating a new profile (created:false)", async () => {
    mockGetProfileByEmail.mockResolvedValue({ id: "existing-1" });

    const res = await addMemberToGroup(NEW_INPUT);

    expect(mockCreateMember).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ profileId: "existing-1" }));
    expect(res).toEqual({ ok: true, value: { profileId: "existing-1", groupId: "group-1", created: false } });
  });

  it("is idempotent when the member is already active in this group (no re-insert)", async () => {
    mockGetProfileByEmail.mockResolvedValue({ id: "existing-1" });
    mockActiveFindFirst.mockResolvedValue({ groupId: "group-1" });

    const res = await addMemberToGroup(NEW_INPUT);

    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(res).toEqual({ ok: true, value: { profileId: "existing-1", groupId: "group-1", created: false } });
  });

  it("rejects (conflict) when the member is already active in another group", async () => {
    mockGetProfileByEmail.mockResolvedValue({ id: "existing-1" });
    mockActiveFindFirst.mockResolvedValue({ groupId: "other-group" });

    const res = await addMemberToGroup(NEW_INPUT);

    expect(res).toEqual({ ok: false, code: "conflict", error: expect.stringContaining("another group") });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("activates an existing non-active (pending/declined) row for this group instead of no-opping", async () => {
    mockGetProfileByEmail.mockResolvedValue({ id: "existing-1" });
    mockActiveFindFirst.mockResolvedValue(undefined); // a `pending` row is invisible to the active lookup

    const res = await addMemberToGroup(NEW_INPUT);

    // Without the upsert this silently left the member `pending` while reporting success.
    expect(mockOnConflict).toHaveBeenCalledWith(
      expect.objectContaining({ set: expect.objectContaining({ status: "active", invitedBy: "leader-1" }) }),
    );
    expect(res).toEqual({ ok: true, value: { profileId: "existing-1", groupId: "group-1", created: false } });
  });

  it("does not overwrite role on conflict (re-adding a group leader can't demote them)", async () => {
    mockGetProfileByEmail.mockResolvedValue({ id: "existing-1" });

    await addMemberToGroup(NEW_INPUT);

    expect(mockOnConflict).toHaveBeenCalledTimes(1);
    expect(mockOnConflict.mock.calls[0][0].set).not.toHaveProperty("role");
  });

  it("propagates a plan-limit failure from createMemberForOrg", async () => {
    mockCreateMember.mockResolvedValue({ ok: false, code: "plan_limit", error: "Member limit reached" });

    const res = await addMemberToGroup(NEW_INPUT);

    expect(res).toEqual({ ok: false, code: "plan_limit", error: "Member limit reached" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  describe("addMemberToGroup — a decline is not silently reversed (PLA-976)", () => {
    it("refuses to re-add a member who previously left the group", async () => {
      // The upsert would otherwise flip `declined` straight back to `active`, reversing
      // the member's decision with no signal to either party.
      mockHasDeclined.mockResolvedValue(true);

      const result = await addMemberToGroup({
        orgId: "org-1",
        leaderProfileId: "leader-1",
        email: "left@example.com",
        firstName: "Left",
        lastName: "Member",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/no longer in your group/);
      expect(mockInsertValues).not.toHaveBeenCalled();
    });

    it("refuses when the member declines BETWEEN the pre-check and the write", async () => {
      // The pre-check is a separate statement, so it is TOCTOU. The setWhere on the
      // conflict clause is the real guard: Postgres evaluates it against the current row,
      // so a row that became declined is skipped and nothing is returned.
      mockHasDeclined.mockResolvedValue(false);
      mockUpsertReturning.mockReturnValue([]);

      const result = await addMemberToGroup({
        orgId: "org-1",
        leaderProfileId: "leader-1",
        email: "raced@example.com",
        firstName: "Raced",
        lastName: "Member",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/no longer in your group/);
    });

    it("scopes the conflict update so a declined row is never reactivated", async () => {
      await addMemberToGroup({
        orgId: "org-1",
        leaderProfileId: "leader-1",
        email: "new@example.com",
        firstName: "New",
        lastName: "Member",
      });

      // JSON.stringify drops the Drizzle SQL object, so assert on the key itself.
      expect(Object.keys(mockOnConflict.mock.calls[0][0] as object)).toContain("setWhere");
    });

    it("still adds a member who has never declined", async () => {
      mockHasDeclined.mockResolvedValue(false);

      const result = await addMemberToGroup({
        orgId: "org-1",
        leaderProfileId: "leader-1",
        email: "new@example.com",
        firstName: "New",
        lastName: "Member",
      });

      expect(result.ok).toBe(true);
    });
  });
});
