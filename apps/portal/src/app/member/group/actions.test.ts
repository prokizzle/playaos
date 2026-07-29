import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireOrgContext, mockAddMemberToGroup, mockEnqueueInviteEmail, mockInvalidate, mockLogError } =
  vi.hoisted(() => ({
    mockRequireOrgContext: vi.fn(),
    mockAddMemberToGroup: vi.fn(),
    mockEnqueueInviteEmail: vi.fn(),
    mockInvalidate: vi.fn(),
    mockLogError: vi.fn(),
  }));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/portal-data/queries/member-groups-ingest", () => ({ addMemberToGroup: mockAddMemberToGroup }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberGroup: mockInvalidate } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));
vi.mock("@playa-os/shared", () => ({ orgOrigin: (slug: string) => `https://${slug}.playaos.app` }));
vi.mock("@/lib/members/invite-email", () => ({ enqueueInviteEmail: mockEnqueueInviteEmail }));

import { addGroupMemberAction } from "./actions";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const VALID = { first_name: "Crew", last_name: "Member", email: "crew@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", orgSlug: "waffles", profileId: "leader-1" });
  mockAddMemberToGroup.mockResolvedValue({
    ok: true,
    value: { profileId: "new-1", groupId: "group-1", created: true },
  });
  mockEnqueueInviteEmail.mockResolvedValue(undefined);
});

describe("addGroupMemberAction", () => {
  it("adds the member and enqueues an invite for a brand-new profile", async () => {
    const result = await addGroupMemberAction(form({ ...VALID, phone: "5551234567" }));

    expect(result).toEqual({ success: true, invited: true });
    // org + leader come from the session, never the form
    expect(mockAddMemberToGroup).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", leaderProfileId: "leader-1", email: "crew@example.com" }),
    );
    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        orgId: "org-1",
        profileId: "new-1",
        email: "crew@example.com",
        origin: "https://waffles.playaos.app",
      }),
    );
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("does NOT re-invite when an existing member is linked into the group (dup handling)", async () => {
    mockAddMemberToGroup.mockResolvedValue({
      ok: true,
      value: { profileId: "existing-1", groupId: "group-1", created: false },
    });

    const result = await addGroupMemberAction(form(VALID));

    expect(result).toEqual({ success: true, invited: false });
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("still succeeds when the invite fails — best-effort, logged not thrown", async () => {
    mockEnqueueInviteEmail.mockRejectedValue(new Error("smtp down"));

    const result = await addGroupMemberAction(form(VALID));

    expect(result).toEqual({ success: true, invited: false });
    expect(mockLogError).toHaveBeenCalled();
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("surfaces the domain error when the caller leads no group (authz)", async () => {
    mockAddMemberToGroup.mockResolvedValue({
      ok: false,
      code: "validation",
      error: "You don't lead a member group in this camp.",
    });

    const result = await addGroupMemberAction(form(VALID));

    expect(result).toEqual({ success: false, error: "You don't lead a member group in this camp." });
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
  });

  it("surfaces the conflict when the member already leads/belongs to another group", async () => {
    mockAddMemberToGroup.mockResolvedValue({
      ok: false,
      code: "conflict",
      error: "This member is already an active member of another group.",
    });

    const result = await addGroupMemberAction(form(VALID));

    expect(result.success).toBe(false);
    expect(result.error).toContain("another group");
  });

  it.each([
    ["email", { first_name: "A", last_name: "B" }],
    ["first name", { last_name: "B", email: "a@b.io" }],
    ["last name", { first_name: "A", email: "a@b.io" }],
  ])("rejects a missing %s without touching the domain fn", async (_label, fields) => {
    const result = await addGroupMemberAction(form(fields as Record<string, string>));

    expect(result.success).toBe(false);
    expect(mockAddMemberToGroup).not.toHaveBeenCalled();
  });

  it("treats a whitespace-only field as missing", async () => {
    const result = await addGroupMemberAction(form({ ...VALID, email: "   " }));

    expect(result.success).toBe(false);
    expect(mockAddMemberToGroup).not.toHaveBeenCalled();
  });
});
