import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const {
  mockRequireOrgContext,
  mockAssertLeads,
  mockProfileFindFirst,
  mockAddMemberToGroup,
  mockSignUpMemberForShift,
  mockInvalidateShifts,
  mockEnqueueInviteEmail,
  mockInvalidate,
  mockLogError,
  mockUpdateGroupMemberProfile,
  mockInvalidateProfile,
  mockInvalidateEventDashboard,
  mockResolveScope,
  mockRequireAdminContext,
  mockSendPush,
  memberOptions,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockAssertLeads: vi.fn(),
  mockProfileFindFirst: vi.fn(),
  mockAddMemberToGroup: vi.fn(),
  mockSignUpMemberForShift: vi.fn(),
  mockInvalidateShifts: vi.fn(),
  mockEnqueueInviteEmail: vi.fn(),
  mockInvalidate: vi.fn(),
  mockLogError: vi.fn(),
  mockUpdateGroupMemberProfile: vi.fn(),
  mockInvalidateProfile: vi.fn(),
  mockInvalidateEventDashboard: vi.fn(),
  mockResolveScope: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockSendPush: vi.fn(),
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "p.id", orgId: "p.org_id" } }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: mockProfileFindFirst } } },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: mockResolveScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: memberOptions }));
vi.mock("@playa-os/portal-data/queries/member-groups", () => ({
  assertLeadsGroupContaining: mockAssertLeads,
}));

vi.mock("@playa-os/portal-data/queries/member-groups-ingest", () => ({ addMemberToGroup: mockAddMemberToGroup }));
vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignUpMemberForShift(...args),
  SHIFT_TIMEZONE: "America/Los_Angeles",
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberGroup: mockInvalidate,
    memberProfile: mockInvalidateProfile,
    memberShifts: mockInvalidateShifts,
    eventDashboard: mockInvalidateEventDashboard,
  },
}));
vi.mock("@playa-os/portal-infra/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
  ValidationError: class ValidationError extends Error {},
}));
vi.mock("@playa-os/portal-data/queries/member-groups-edit", () => ({
  updateGroupMemberProfile: mockUpdateGroupMemberProfile,
  LEADER_EDITABLE_PROFILE_FIELDS: [
    "phone",
    "dietaryRestrictions",
    "hasEpipen",
    "tshirtSize",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
  ],
  LEADER_EDITABLE_CAMP_YEAR_FIELDS: ["arrivalDate", "departureDate"],
}));
vi.mock("@playa-os/portal-data/notifications/push", () => ({ sendPush: mockSendPush }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));
vi.mock("@playa-os/shared", () => ({ orgOrigin: (slug: string) => `https://${slug}.playaos.app` }));
vi.mock("@/lib/members/invite-email", () => ({ enqueueInviteEmail: mockEnqueueInviteEmail }));

import {
  addGroupMemberAction,
  inviteGroupMemberAction,
  signUpGroupMemberForShiftAction,
  updateGroupMemberAction,
} from "./actions";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

// The invite is opt-in since PLA-975, so the fixture for the invite-path tests asks
// for it explicitly. Opt-out behaviour is covered in its own describe block below.
const VALID = { first_name: "Crew", last_name: "Member", email: "crew@example.com", send_invite: "true" };

const ACTOR = { orgId: "org-1", profileId: "leader-1", role: "member" };
const ANNUAL_2026 = { kind: "annual", year: 2026 } as const;
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn", timezone: "America/Denver" }, 2026);

beforeEach(() => {
  vi.clearAllMocks();
  mockResolveScope.mockReset();
  mockRequireOrgContext.mockResolvedValue({ ...ACTOR, orgSlug: "waffles" });
  // The default rendered scope is the annual path, which passes only its year to the signup call.
  mockResolveScope.mockResolvedValue(ANNUAL_2026);
  mockAddMemberToGroup.mockResolvedValue({
    ok: true,
    value: { profileId: "new-1", groupId: "group-1", created: true },
  });
  mockEnqueueInviteEmail.mockResolvedValue(undefined);
  mockUpdateGroupMemberProfile.mockResolvedValue({
    groupId: "group-1",
    updatedProfileFields: [],
    updatedCampYearFields: [],
  });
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

  // Email is no longer required (ADR-060) — only the name is. The address-less cases
  // are covered in their own describe block below.
  it.each([
    ["first name", { last_name: "B", email: "a@b.io" }],
    ["last name", { first_name: "A", email: "a@b.io" }],
  ])("rejects a missing %s without touching the domain fn", async (_label, fields) => {
    const result = await addGroupMemberAction(form(fields as Record<string, string>));

    expect(result.success).toBe(false);
    expect(mockAddMemberToGroup).not.toHaveBeenCalled();
  });

  it("treats a whitespace-only NAME as missing", async () => {
    const result = await addGroupMemberAction(form({ ...VALID, first_name: "   " }));

    expect(result.success).toBe(false);
    expect(mockAddMemberToGroup).not.toHaveBeenCalled();
  });

  it("treats a whitespace-only EMAIL as no address, not as an error", async () => {
    const result = await addGroupMemberAction(form({ ...VALID, email: "   " }));

    expect(result.success).toBe(true);
    expect(mockAddMemberToGroup).toHaveBeenCalledWith(expect.objectContaining({ email: null }));
  });
});

describe("updateGroupMemberAction", () => {
  it("forwards only allowlisted fields, with leader + org from the session", async () => {
    const fd = form({
      target_profile_id: "member-1",
      phone: "5551234567",
      tshirtSize: "L",
      dietaryRestrictions: "vegan, gluten-free",
      arrivalDate: "2026-08-25",
    });

    const result = await updateGroupMemberAction(fd);

    expect(result).toEqual({ success: true });
    expect(mockUpdateGroupMemberProfile).toHaveBeenCalledWith(
      expect.objectContaining({ leaderProfileId: "leader-1", targetProfileId: "member-1", orgId: "org-1" }),
    );
    const { fields } = mockUpdateGroupMemberProfile.mock.calls[0][0];
    expect(fields).toMatchObject({
      phone: "5551234567",
      tshirtSize: "L",
      dietaryRestrictions: ["vegan", "gluten-free"],
      arrivalDate: "2026-08-25",
    });
  });

  it("never forwards an identity field even when the form supplies one", async () => {
    const fd = form({ target_profile_id: "member-1", phone: "555", role: "admin", email: "attacker@evil.test" });

    await updateGroupMemberAction(fd);

    const { fields } = mockUpdateGroupMemberProfile.mock.calls[0][0];
    expect(fields).not.toHaveProperty("role");
    expect(fields).not.toHaveProperty("email");
    expect(fields).toHaveProperty("phone", "555");
  });

  it("surfaces the domain error when the leader doesn't lead the target's group", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
    mockUpdateGroupMemberProfile.mockRejectedValue(new ForbiddenError("That member isn't in a group you lead."));

    const result = await updateGroupMemberAction(form({ target_profile_id: "member-9", phone: "555" }));

    expect(result).toEqual({ success: false, error: "That member isn't in a group you lead." });
    expect(mockInvalidate).not.toHaveBeenCalled();
  });

  it("collapses an unexpected error and logs it", async () => {
    mockUpdateGroupMemberProfile.mockRejectedValue(new Error("pg: connection reset"));

    const result = await updateGroupMemberAction(form({ target_profile_id: "member-1", phone: "555" }));

    expect(result.success).toBe(false);
    expect(result.error).toBe("Couldn't save those changes.");
    expect(result.error).not.toContain("pg:");
    expect(mockLogError).toHaveBeenCalled();
  });

  it("rejects a missing target without calling the domain fn", async () => {
    const result = await updateGroupMemberAction(form({ phone: "555" }));

    expect(result.success).toBe(false);
    expect(mockUpdateGroupMemberProfile).not.toHaveBeenCalled();
  });

  it("sends an unchecked EpiPen box as false, not absent", async () => {
    // A real browser OMITS an unchecked checkbox from the submission — it does not send "false".
    // Build the FormData without the key at all, which is what actually reaches the action.
    await updateGroupMemberAction(form({ target_profile_id: "member-1", phone: "5551234567" }));

    const { fields } = mockUpdateGroupMemberProfile.mock.calls[0][0];
    expect(fields.hasEpipen).toBe(false);
  });

  it("sends a checked EpiPen box as true", async () => {
    await updateGroupMemberAction(form({ target_profile_id: "member-1", hasEpipen: "true" }));

    const { fields } = mockUpdateGroupMemberProfile.mock.calls[0][0];
    expect(fields.hasEpipen).toBe(true);
  });
});

describe("addGroupMemberAction — invite is opt-in (PLA-975)", () => {
  it("does NOT email a new member when the leader didn't ask to invite", async () => {
    // Many group members never log in; mailing them anyway is noise. The leader is
    // their point of contact.
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "p-1", groupId: "g-1", created: true } });

    const result = await addGroupMemberAction(
      form({ email: "a@b.com", first_name: "A", last_name: "B" }), // send_invite absent
    );

    expect(result.success).toBe(true);
    expect(result.invited).toBe(false);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("emails a new member when the leader checked the box", async () => {
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "p-1", groupId: "g-1", created: true } });

    const result = await addGroupMemberAction(
      form({ email: "a@b.com", first_name: "A", last_name: "B", send_invite: "true" }),
    );

    expect(result.success).toBe(true);
    expect(result.invited).toBe(true);
    expect(mockEnqueueInviteEmail).toHaveBeenCalledTimes(1);
  });

  it("still never emails an EXISTING profile, even with the box checked", async () => {
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "p-1", groupId: "g-1", created: false } });

    const result = await addGroupMemberAction(
      form({ email: "a@b.com", first_name: "A", last_name: "B", send_invite: "true" }),
    );

    expect(result.success).toBe(true);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });
});

describe("addGroupMemberAction — members with no email (ADR-060)", () => {
  it("adds a member with NO email address", async () => {
    // A partner, a child, or an RV-mate may have no address at all and still needs to
    // be on the roster for meals, shelter and headcounts.
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "p-1", groupId: "g-1", created: true } });

    const result = await addGroupMemberAction(form({ first_name: "Kid", last_name: "Nomad" }));

    expect(result.success).toBe(true);
    expect(mockAddMemberToGroup).toHaveBeenCalledWith(expect.objectContaining({ email: null }));
  });

  it("never tries to invite an address-less member, even with the box checked", async () => {
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "p-1", groupId: "g-1", created: true } });

    const result = await addGroupMemberAction(form({ first_name: "Kid", last_name: "Nomad", send_invite: "true" }));

    expect(result.success).toBe(true);
    expect(result.invited).toBe(false);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("still requires a first and last name", async () => {
    const result = await addGroupMemberAction(form({ last_name: "Nomad" }));

    expect(result.success).toBe(false);
    expect(mockAddMemberToGroup).not.toHaveBeenCalled();
  });
});

describe("inviteGroupMemberAction", () => {
  beforeEach(() => {
    mockAssertLeads.mockResolvedValue("g-1");
    mockProfileFindFirst.mockResolvedValue({
      id: "p-1",
      email: "a@b.com",
      name: "A B",
      firstName: "A",
      lastName: "B",
      invitedAt: null,
      supabaseUserId: null,
    });
  });

  it("invites a member of the group the caller leads", async () => {
    const result = await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(result.success).toBe(true);
    expect(mockAssertLeads).toHaveBeenCalledWith("leader-1", "p-1", "org-1");
    expect(mockInvalidate).toHaveBeenCalled();
  });

  it("STAMPS invited_at on a first invite (member added without one)", async () => {
    // This is the primary PLA-975 flow: added roster-only, invited later. The roster
    // reads invited_at to show "Invite sent", so failing to stamp it leaves the member
    // reading "No account" no matter how many invites go out.
    mockProfileFindFirst.mockResolvedValue({
      id: "p-1",
      email: "a@b.com",
      name: "A B",
      firstName: "A",
      lastName: "B",
      invitedAt: null,
    });

    await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ updateInvitedAt: true }),
    );
  });

  it("PRESERVES the original invited_at on a re-send", async () => {
    mockProfileFindFirst.mockResolvedValue({
      id: "p-1",
      email: "a@b.com",
      name: "A B",
      firstName: "A",
      lastName: "B",
      invitedAt: "2026-07-01T00:00:00Z",
    });

    await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(mockEnqueueInviteEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ updateInvitedAt: false }),
    );
  });

  it("refuses a target outside the caller's group", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
    mockAssertLeads.mockRejectedValue(new ForbiddenError("not a leader"));

    const result = await inviteGroupMemberAction(form({ target_profile_id: "outsider" }));

    expect(result.success).toBe(false);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("refuses to re-invite a member who already has an account (server-side, not UI-only)", async () => {
    // The roster hides the button in this case, but the action must enforce it too —
    // otherwise a crafted request mails a sign-in link to an already-active member.
    mockProfileFindFirst.mockResolvedValue({
      id: "p-1",
      email: "a@b.com",
      name: "A B",
      firstName: "A",
      lastName: "B",
      invitedAt: "2026-07-01T00:00:00Z",
      supabaseUserId: "sb-user-1",
    });

    const result = await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/already has an account/i);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("does NOT report an infrastructure failure as an authorization failure", async () => {
    mockAssertLeads.mockRejectedValue(new Error("connection reset"));

    await expect(inviteGroupMemberAction(form({ target_profile_id: "p-1" }))).rejects.toThrow(/connection reset/);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("refuses a member with no email on file", async () => {
    mockProfileFindFirst.mockResolvedValue({
      id: "p-1",
      email: null,
      name: "A B",
      firstName: "A",
      lastName: "B",
      invitedAt: null,
      supabaseUserId: null,
    });

    const result = await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/email address/i);
    expect(mockEnqueueInviteEmail).not.toHaveBeenCalled();
  });

  it("SURFACES a send failure instead of reporting success", async () => {
    // Unlike the best-effort invite on the add path, the leader explicitly asked
    // for this one — silently succeeding would be a lie.
    mockEnqueueInviteEmail.mockRejectedValue(new Error("smtp down"));

    const result = await inviteGroupMemberAction(form({ target_profile_id: "p-1" }));

    expect(result.success).toBe(false);
    expect(mockLogError).toHaveBeenCalled();
  });
});

describe("signUpGroupMemberForShiftAction (PLA-972)", () => {
  beforeEach(() => {
    mockAssertLeads.mockResolvedValue("g-1");
    mockSignUpMemberForShift.mockResolvedValue(undefined);
  });

  it("signs a group member up, recording the LEADER as the actor", async () => {
    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2", shift_id: "shift-1" }));

    expect(result.success).toBe(true);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-2",
      actorProfileId: "leader-1",
      shiftId: "shift-1",
      // The rendered annual scope's year (playa-0i3qp.11.27).
      annualYear: 2026,
    });
    // Both surfaces change: the group roster and the member's own shift list.
    expect(mockInvalidate).toHaveBeenCalled();
    expect(mockInvalidateShifts).toHaveBeenCalled();
  });

  it("runs the leader-relationship gate BEFORE touching the signup guard", async () => {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
    mockAssertLeads.mockRejectedValue(new ForbiddenError("not a leader"));

    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "outsider", shift_id: "shift-1" }));

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/isn't in a group you lead/);
    // The write must not be attempted at all for an unauthorized target.
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("does NOT report an infrastructure failure as an authorization failure", async () => {
    // A bare catch around the leader gate would turn a database outage into
    // "that member isn't in a group you lead" — misleading, and it hides the real error.
    mockAssertLeads.mockRejectedValue(new Error("connection reset"));

    await expect(
      signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2", shift_id: "shift-1" })),
    ).rejects.toThrow(/connection reset/);
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });

  it("surfaces a capacity rejection so the leader can pick another shift", async () => {
    const { ConflictError } = await import("@playa-os/portal-infra/errors");
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("This shift is full"));

    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2", shift_id: "shift-1" }));

    expect(result.success).toBe(false);
    expect(result.error).toBe("This shift is full");
  });

  it("surfaces an eligibility rejection verbatim", async () => {
    const { ValidationError } = await import("@playa-os/portal-infra/errors");
    mockSignUpMemberForShift.mockRejectedValue(
      new ValidationError("This shift is outside the member's attendance dates"),
    );

    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2", shift_id: "shift-1" }));

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/attendance dates/);
  });

  it("collapses an unexpected error rather than leaking it", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new Error("connection reset"));

    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2", shift_id: "shift-1" }));

    expect(result.success).toBe(false);
    expect(result.error).not.toMatch(/connection reset/);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("rejects a missing shift id without calling the guard", async () => {
    const result = await signUpGroupMemberForShiftAction(form({ target_profile_id: "member-2" }));

    expect(result.success).toBe(false);
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
  });
});

/**
 * Both scope-bound actions re-authorize the rendered `scope_token` (ADR-132, playa-0i3qp.11.2.22)
 * with `mutate_own` and explicit write access, never the event cookie. A forged, missing or
 * archived token is a failed Result and writes nothing.
 */
describe("scope-bound group actions", () => {
  beforeEach(() => {
    mockAssertLeads.mockResolvedValue("g-1");
    mockSignUpMemberForShift.mockResolvedValue(undefined);
  });

  async function forbidden(message: string) {
    const { ForbiddenError } = await import("@playa-os/portal-infra/errors");
    return new ForbiddenError(message);
  }

  it("re-authorizes the update's token with mutate_own and explicit write access", async () => {
    await updateGroupMemberAction(form({ target_profile_id: "member-1", phone: "555", scope_token: "event-a" }));

    expect(mockResolveScope).toHaveBeenCalledTimes(1);
    expect(mockResolveScope).toHaveBeenCalledWith(ACTOR, "event-a", "mutate_own", {
      ...memberOptions,
      access: "write",
    });
  });

  it("re-authorizes the sign-up's token with mutate_own and explicit write access", async () => {
    await signUpGroupMemberForShiftAction(
      form({ target_profile_id: "member-2", shift_id: "shift-1", scope_token: "annual:2026" }),
    );

    expect(mockResolveScope).toHaveBeenCalledWith(ACTOR, "annual:2026", "mutate_own", {
      ...memberOptions,
      access: "write",
    });
  });

  it("passes a missing token through to the guard, which refuses it", async () => {
    mockResolveScope.mockRejectedValue(await forbidden("Missing event scope"));

    const result = await updateGroupMemberAction(form({ target_profile_id: "member-1", arrivalDate: "2026-08-25" }));

    expect(mockResolveScope.mock.calls[0]?.[1]).toBeNull();
    expect(result).toEqual({ success: false, error: "Missing event scope" });
    expect(mockUpdateGroupMemberProfile).not.toHaveBeenCalled();
  });

  it("refuses a forged update token with Forbidden and writes nothing", async () => {
    mockResolveScope.mockRejectedValue(await forbidden("Event is not available"));

    const result = await updateGroupMemberAction(
      form({ target_profile_id: "member-1", arrivalDate: "2026-08-25", scope_token: "event-forged" }),
    );

    expect(result).toEqual({ success: false, error: "Event is not available" });
    expect(mockUpdateGroupMemberProfile).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(mockInvalidateProfile).not.toHaveBeenCalled();
  });

  it("refuses an archived event's sign-up token with Forbidden and signs no one up", async () => {
    // For a member an archived event is not published, so the guard answers "not available".
    mockResolveScope.mockRejectedValue(await forbidden("Event is not available"));

    const result = await signUpGroupMemberForShiftAction(
      form({ target_profile_id: "member-2", shift_id: "shift-1", scope_token: "event-archived" }),
    );

    expect(result).toEqual({ success: false, error: "Event is not available" });
    expect(mockAssertLeads).not.toHaveBeenCalled();
    expect(mockSignUpMemberForShift).not.toHaveBeenCalled();
    expect(mockInvalidateShifts).not.toHaveBeenCalled();
  });

  it("propagates an infrastructure failure from the scope guard instead of calling it Forbidden", async () => {
    mockResolveScope.mockRejectedValue(new Error("connection reset"));

    await expect(
      updateGroupMemberAction(form({ target_profile_id: "member-1", phone: "555", scope_token: "event-a" })),
    ).rejects.toThrow(/connection reset/);
    expect(mockUpdateGroupMemberProfile).not.toHaveBeenCalled();
  });

  it("passes the event scope into updateGroupMemberProfile for an event token", async () => {
    mockResolveScope.mockResolvedValue(EVENT_A);

    const result = await updateGroupMemberAction(
      form({ target_profile_id: "member-1", arrivalDate: "2026-08-25", scope_token: "event-a" }),
    );

    expect(result).toEqual({ success: true });
    expect(mockUpdateGroupMemberProfile).toHaveBeenCalledWith({
      leaderProfileId: "leader-1",
      targetProfileId: "member-1",
      orgId: "org-1",
      fields: expect.objectContaining({ arrivalDate: "2026-08-25" }),
      scope: { eventId: "event-a" },
    });
    expect(mockInvalidateEventDashboard).toHaveBeenCalledWith("event-a");
  });

  it("passes the year scope into updateGroupMemberProfile for an annual token", async () => {
    const result = await updateGroupMemberAction(
      form({ target_profile_id: "member-1", departureDate: "2026-09-01", scope_token: "annual:2026" }),
    );

    expect(result).toEqual({ success: true });
    expect(mockUpdateGroupMemberProfile.mock.calls[0]?.[0]?.scope).toEqual({ year: 2026 });
    expect(mockInvalidateEventDashboard).not.toHaveBeenCalled();
  });

  it("surfaces the not-registered rejection for an event the member does not take part in", async () => {
    const { ValidationError } = await import("@playa-os/portal-infra/errors");
    mockResolveScope.mockResolvedValue(EVENT_A);
    mockUpdateGroupMemberProfile.mockRejectedValue(new ValidationError("Sam isn't registered for this event"));

    const result = await updateGroupMemberAction(
      form({ target_profile_id: "member-1", arrivalDate: "2026-08-25", scope_token: "event-a" }),
    );

    expect(result).toEqual({ success: false, error: "Sam isn't registered for this event" });
    // A rejected edit (including a crafted one against a cancelled participation, whose seat
    // release rolled back with the transaction) fires no notification and no cache invalidation.
    expect(mockSendPush).not.toHaveBeenCalled();
    expect(mockInvalidate).not.toHaveBeenCalled();
    expect(mockInvalidateProfile).not.toHaveBeenCalled();
    expect(mockInvalidateEventDashboard).not.toHaveBeenCalled();
  });

  it("signs up within the event, in the event's time zone, for an event token", async () => {
    mockResolveScope.mockResolvedValue(EVENT_A);

    const result = await signUpGroupMemberForShiftAction(
      form({ target_profile_id: "member-2", shift_id: "shift-1", scope_token: "event-a" }),
    );

    expect(result.success).toBe(true);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-2",
      actorProfileId: "leader-1",
      shiftId: "shift-1",
      eventId: "event-a",
      timeZone: "America/Denver",
    });
    expect(mockInvalidateEventDashboard).toHaveBeenCalledWith("event-a");
  });

  it("passes no event or time zone to the sign-up for an annual token", async () => {
    await signUpGroupMemberForShiftAction(
      form({ target_profile_id: "member-2", shift_id: "shift-1", scope_token: "annual:2026" }),
    );

    const input = mockSignUpMemberForShift.mock.calls[0]?.[0];
    expect(input).not.toHaveProperty("eventId");
    expect(input).not.toHaveProperty("timeZone");
    // The year comes from the re-authorized token, never a fresh active-year read (playa-0i3qp.11.27).
    expect(input).toHaveProperty("annualYear", 2026);
    expect(mockInvalidateEventDashboard).not.toHaveBeenCalled();
  });

  it("does not resolve a scope for the unscoped actions", async () => {
    mockAddMemberToGroup.mockResolvedValue({ ok: true, value: { profileId: "new-1", groupId: "g-1", created: false } });

    await addGroupMemberAction(form(VALID));

    expect(mockResolveScope).not.toHaveBeenCalled();
  });
});
