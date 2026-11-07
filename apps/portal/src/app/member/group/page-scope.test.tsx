// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Leader group page on the request scope (ADR-132, playa-0i3qp.11.2.22). High-risk paths:
 * - only a leader's view resolves a scope; the managed-member and no-group branches never do;
 * - the dashboard and the shift picker read event A's scope, never B's, in A's time zone;
 * - active members with no participation in A are listed apart, with no dates and no shift picker;
 * - the annual path binds the scope's year, never the server clock;
 * - an unrenderable scope reads no dashboard and shows the member fallback;
 * - every scope-bound form carries the rendered token.
 *
 * The participation WHERE clause itself (org, event, member ids, visible statuses) is asserted in
 * portal-data's member-groups-dashboard.test.ts; here the page must hand it A's scope.
 */

interface EditProps {
  scopeToken: string;
  showDates: boolean;
  member: { profileId: string; arrivalDate: string | null; departureDate: string | null };
}
interface ShiftProps {
  scopeToken: string;
  targetProfileId: string;
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockGetLeadGroup: vi.fn(),
  mockListGroupMembers: vi.fn(),
  mockGetMembership: vi.fn(),
  mockGetDashboard: vi.fn(),
  mockListOpenShifts: vi.fn(),
  mockProfilesFindMany: vi.fn(),
  mockProfilesFindFirst: vi.fn(),
  mockGroupsFindFirst: vi.fn(),
  mockGroupMembersFindFirst: vi.fn(),
  editProps: [] as EditProps[],
  shiftProps: [] as ShiftProps[],
  memberOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>
      unavailable:{scope.kind}:{action}
    </p>
  ),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findMany: h.mockProfilesFindMany, findFirst: h.mockProfilesFindFirst },
      memberGroups: { findFirst: h.mockGroupsFindFirst },
      memberGroupMembers: { findFirst: h.mockGroupMembersFindFirst },
    },
  },
}));
vi.mock("@playa-os/portal-data/queries/member-groups", () => ({
  getLeadGroup: h.mockGetLeadGroup,
  listGroupMembers: h.mockListGroupMembers,
}));
vi.mock("@playa-os/portal-data/queries/member-groups-lifecycle", () => ({
  getMemberGroupMembership: h.mockGetMembership,
}));
vi.mock("@playa-os/portal-data/queries/member-groups-dashboard", () => ({
  getGroupDashboard: h.mockGetDashboard,
  listOpenShifts: h.mockListOpenShifts,
}));
vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({ SHIFT_TIMEZONE: "America/Los_Angeles" }));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
  Badge: ({ children }: { children?: ReactNode }) => <span data-badge="">{children}</span>,
}));
vi.mock("./actions", () => ({
  addGroupMemberAction: vi.fn(),
  inviteGroupMemberAction: vi.fn(),
  leaveGroupAction: vi.fn(),
  removeGroupMemberAction: vi.fn(),
  signUpGroupMemberForShiftAction: vi.fn(),
  updateGroupMemberAction: vi.fn(),
}));
vi.mock("./add-group-member-form", () => ({ AddGroupMemberForm: () => null }));
vi.mock("./invite-group-member-button", () => ({ InviteGroupMemberButton: () => null }));
vi.mock("./leave-group-button", () => ({ LeaveGroupButton: () => <span>leave-group</span> }));
vi.mock("./remove-group-member-button", () => ({ RemoveGroupMemberButton: () => null }));
vi.mock("./edit-group-member-form", () => ({
  EditGroupMemberForm: (props: EditProps) => {
    h.editProps.push(props);
    return null;
  },
}));
vi.mock("./sign-up-member-for-shift-form", () => ({
  SignUpMemberForShiftForm: (props: ShiftProps) => {
    h.shiftProps.push(props);
    return null;
  },
}));

const { default: MemberGroupPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "leader-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn", timezone: "America/Denver" }, 2026);
const GROUP = { id: "group-1", name: "RV Crew" };

function membership(profileId: string, role = "member", status = "active") {
  return { id: `m-${profileId}`, groupId: GROUP.id, orgId: "org-1", profileId, role, status };
}

function profile(id: string, name: string) {
  return {
    id,
    name,
    firstName: null,
    lastName: null,
    email: `${id}@example.com`,
    invitedAt: null,
    supabaseUserId: null,
  };
}

function dashboardRow(profileId: string, name: string, participating: boolean, dates: [string, string] | null) {
  return {
    profileId,
    name,
    email: `${profileId}@example.com`,
    membershipStatus: "active",
    role: "member",
    accountState: "no_account",
    participating,
    arrivalDate: dates?.[0] ?? null,
    departureDate: dates?.[1] ?? null,
    missingFields: [],
    shiftCount: 0,
  };
}

function expectNoScopedReads() {
  expect(h.mockListGroupMembers).not.toHaveBeenCalled();
  expect(h.mockProfilesFindMany).not.toHaveBeenCalled();
  expect(h.mockGetDashboard).not.toHaveBeenCalled();
  expect(h.mockListOpenShifts).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockGetScope,
    h.mockGetLeadGroup,
    h.mockListGroupMembers,
    h.mockGetMembership,
    h.mockGetDashboard,
    h.mockListOpenShifts,
    h.mockProfilesFindMany,
    h.mockProfilesFindFirst,
    h.mockGroupsFindFirst,
    h.mockGroupMembersFindFirst,
  ]) {
    mock.mockReset();
  }
  h.editProps.length = 0;
  h.shiftProps.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockGetLeadGroup.mockResolvedValue(GROUP);
  h.mockListGroupMembers.mockResolvedValue([
    membership("leader-1", "leader"),
    membership("member-a"),
    membership("member-b"),
  ]);
  h.mockProfilesFindMany.mockResolvedValue([
    profile("leader-1", "Lee Leader"),
    profile("member-a", "Ann Attending"),
    profile("member-b", "Bo Elsewhere"),
  ]);
  // Ann and the leader hold a participation in event A; Bo does not (he may be in event B).
  h.mockGetDashboard.mockResolvedValue({
    members: [
      dashboardRow("leader-1", "Lee Leader", true, ["2026-08-24", "2026-09-01"]),
      dashboardRow("member-a", "Ann Attending", true, ["2026-08-25", "2026-08-31"]),
      dashboardRow("member-b", "Bo Elsewhere", false, null),
    ],
    participantCount: 2,
    incompleteCount: 0,
    noShiftCount: 1,
  });
  h.mockListOpenShifts.mockResolvedValue([{ id: "shift-1", label: "2026-08-26 — Kitchen", slotsLeft: 2 }]);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member group page scope", () => {
  it("keys the page root by the scope token, so switching events remounts every form", async () => {
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await MemberGroupPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2026));
    const keyAgain = await keyFor(EVENT_A);

    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    // Revalidating the same scope keeps the key, so drafts survive.
    expect(keyAgain).toBe(keyA);
  });

  it("reads the dashboard and open shifts for event A only, in A's time zone", async () => {
    render(await MemberGroupPage());

    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberOptions);
    expect(h.mockGetDashboard).toHaveBeenCalledTimes(1);
    expect(h.mockGetDashboard).toHaveBeenCalledWith("group-1", "org-1", { eventId: "event-a" });
    expect(h.mockListOpenShifts).toHaveBeenCalledWith("org-1", { eventId: "event-a" }, "America/Denver");
    expect(JSON.stringify(h.mockGetDashboard.mock.calls)).not.toContain("event-b");
  });

  it("lists A's participants in the main table and the rest under 'Not registered'", async () => {
    render(await MemberGroupPage());

    const main = screen.getByRole("region", { name: "Group members (2)" });
    expect(within(main).getByText("Ann Attending")).toBeTruthy();
    expect(within(main).getByText("Lee Leader")).toBeTruthy();
    expect(within(main).queryByText("Bo Elsewhere")).toBeNull();

    const notRegistered = screen.getByRole("region", { name: "Not registered for Main Burn (1)" });
    expect(within(notRegistered).getByText("Bo Elsewhere")).toBeTruthy();
    expect(within(notRegistered).queryByText("Ann Attending")).toBeNull();

    // The headline counts participants, not the whole group.
    expect(screen.getByText("registered for Main Burn")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("badges a pending member in the main table and says so in the count", async () => {
    h.mockListGroupMembers.mockResolvedValue([
      membership("leader-1", "leader"),
      membership("member-a"),
      membership("member-b"),
      membership("member-p", "member", "pending"),
    ]);
    h.mockProfilesFindMany.mockResolvedValue([
      profile("leader-1", "Lee Leader"),
      profile("member-a", "Ann Attending"),
      profile("member-b", "Bo Elsewhere"),
      profile("member-p", "Pat Pending"),
    ]);

    render(await MemberGroupPage());

    const main = screen.getByRole("region", { name: "Group members (3, 1 pending)" });
    const badges = Array.from(main.querySelectorAll("[data-badge]")).map((el) => el.textContent);
    expect(badges).toEqual(["Pending"]);
    expect(within(main).getByText("Pending").closest("td")?.textContent).toContain("Pat Pending");
    // A pending member is not a non-participant: they never land in the "Not registered" list.
    const notRegistered = screen.getByRole("region", { name: "Not registered for Main Burn (1)" });
    expect(within(notRegistered).queryByText(/Pat Pending/)).toBeNull();
  });

  it("rosters pending and active participants, never a removed (declined) member", async () => {
    h.mockListGroupMembers.mockResolvedValue([
      membership("leader-1", "leader"),
      membership("member-a"),
      membership("member-b"),
      membership("member-p", "member", "pending"),
      membership("member-d", "member", "declined"),
    ]);
    h.mockProfilesFindMany.mockResolvedValue([
      profile("leader-1", "Lee Leader"),
      profile("member-a", "Ann Attending"),
      profile("member-b", "Bo Elsewhere"),
      profile("member-p", "Pat Pending"),
      profile("member-d", "Dee Departed"),
    ]);

    render(await MemberGroupPage());

    // Counted: the two active participants and the pending membership.
    const main = screen.getByRole("region", { name: "Group members (3, 1 pending)" });
    expect(within(main).getByText("Lee Leader")).toBeTruthy();
    expect(within(main).getByText("Ann Attending")).toBeTruthy();
    expect(within(main).getByText(/Pat Pending/)).toBeTruthy();
    // Excluded from the roster: an active non-participant (listed as not registered) and a
    // declined membership (in neither list).
    expect(within(main).queryByText("Bo Elsewhere")).toBeNull();
    expect(within(main).queryByText("Dee Departed")).toBeNull();
    const notRegistered = screen.getByRole("region", { name: "Not registered for Main Burn (1)" });
    expect(within(notRegistered).getByText("Bo Elsewhere")).toBeTruthy();
    expect(within(notRegistered).queryByText("Dee Departed")).toBeNull();
    expect(screen.queryByText("Dee Departed")).toBeNull();
    expect(h.editProps.map((p) => p.member.profileId)).not.toContain("member-d");
  });

  it("keeps a declined membership in the annual roster, as before", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockListGroupMembers.mockResolvedValue([
      membership("leader-1", "leader"),
      membership("member-a"),
      membership("member-d", "member", "declined"),
    ]);
    h.mockProfilesFindMany.mockResolvedValue([
      profile("leader-1", "Lee Leader"),
      profile("member-a", "Ann Attending"),
      profile("member-d", "Dee Departed"),
    ]);

    render(await MemberGroupPage());

    const main = screen.getByRole("region", { name: "Group members (3)" });
    expect(within(main).getByText("Dee Departed")).toBeTruthy();
  });

  it("gives a non-participant no dates and no shift picker, and a participant A's dates", async () => {
    render(await MemberGroupPage());

    const bo = h.editProps.find((p) => p.member.profileId === "member-b");
    expect(bo?.showDates).toBe(false);
    expect(bo?.member.arrivalDate).toBeNull();
    expect(bo?.member.departureDate).toBeNull();
    expect(h.shiftProps.map((p) => p.targetProfileId)).not.toContain("member-b");

    const ann = h.editProps.find((p) => p.member.profileId === "member-a");
    expect(ann?.showDates).toBe(true);
    expect(ann?.member.arrivalDate).toBe("2026-08-25");
    expect(ann?.member.departureDate).toBe("2026-08-31");
    expect(h.shiftProps.map((p) => p.targetProfileId)).toEqual(expect.arrayContaining(["leader-1", "member-a"]));
  });

  it("binds every scope-bound form to the rendered event token", async () => {
    render(await MemberGroupPage());

    expect(h.editProps).toHaveLength(3);
    expect(h.editProps.every((p) => p.scopeToken === "event-a")).toBe(true);
    expect(h.shiftProps.length).toBeGreaterThan(0);
    expect(h.shiftProps.every((p) => p.scopeToken === "event-a")).toBe(true);
  });

  it("binds the annual scope's year, not the clock, and treats every member as participating", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.mockGetDashboard.mockResolvedValue({
      members: [
        dashboardRow("leader-1", "Lee Leader", true, null),
        dashboardRow("member-a", "Ann Attending", true, ["2026-08-25", "2026-08-31"]),
        dashboardRow("member-b", "Bo Elsewhere", true, null),
      ],
      participantCount: 3,
      incompleteCount: 0,
      noShiftCount: 3,
    });

    render(await MemberGroupPage());

    expect(h.mockGetDashboard).toHaveBeenCalledWith("group-1", "org-1", { year: 2026 });
    expect(h.mockListOpenShifts).toHaveBeenCalledWith("org-1", { year: 2026 }, "America/Los_Angeles");
    expect(JSON.stringify(h.mockGetDashboard.mock.calls)).not.toContain("2031");
    expect(screen.queryByText(/Not registered/)).toBeNull();
    expect(screen.getByRole("region", { name: "Group members (3)" })).toBeTruthy();
    expect(h.editProps.every((p) => p.showDates && p.scopeToken === "annual:2026")).toBe(true);
  });

  it("renders the event picker notice and reads no dashboard when the year has several events", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    render(await MemberGroupPage());

    expect(screen.getByText("unavailable:event_required:/member/group")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("RV Crew");
    expectNoScopedReads();
  });

  it("hands an unknown event to the fallback (which 404s) and reads no dashboard", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    render(await MemberGroupPage());

    expect(screen.getByText("unavailable:event_not_found:/member/group")).toBeTruthy();
    expectNoScopedReads();
  });

  it("never resolves a scope for a managed member", async () => {
    h.mockGetLeadGroup.mockResolvedValue(null);
    h.mockGetMembership.mockResolvedValue({ groupId: "group-1" });
    h.mockGroupsFindFirst.mockResolvedValue(GROUP);
    h.mockGroupMembersFindFirst.mockResolvedValue({ profileId: "leader-9" });
    h.mockProfilesFindFirst.mockResolvedValue({ name: "Pat Leader", firstName: null, lastName: null });

    render(await MemberGroupPage());

    expect(screen.getByText("Pat Leader")).toBeTruthy();
    expect(screen.getByText("leave-group")).toBeTruthy();
    expect(h.mockGetScope).not.toHaveBeenCalled();
    expectNoScopedReads();
  });

  it("never resolves a scope for a member outside any group", async () => {
    h.mockGetLeadGroup.mockResolvedValue(null);
    h.mockGetMembership.mockResolvedValue(null);

    render(await MemberGroupPage());

    expect(screen.getByText(/You don't lead a member group/)).toBeTruthy();
    expect(h.mockGetScope).not.toHaveBeenCalled();
    expectNoScopedReads();
  });
});
