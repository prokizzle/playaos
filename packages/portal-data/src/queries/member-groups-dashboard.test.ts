import { beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { mockSelectResults, mockGetActiveYear } = vi.hoisted(() => ({
  mockSelectResults: [] as unknown[][],
  mockGetActiveYear: vi.fn(),
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: {
    id: "p.id",
    orgId: "p.org_id",
    name: "p.name",
    firstName: "p.first",
    lastName: "p.last",
    email: "p.email",
    phone: "p.phone",
    emergencyContactName: "p.ecn",
    emergencyContactPhone: "p.ecp",
    tshirtSize: "p.tshirt",
    invitedAt: "p.invited_at",
    supabaseUserId: "p.sub",
  },
  memberGroupMembers: {
    profileId: "m.profile_id",
    groupId: "m.group_id",
    orgId: "m.org_id",
    status: "m.status",
    role: "m.role",
  },
  memberCampYears: {
    userId: "mcy.user",
    year: "mcy.year",
    orgId: "mcy.org",
    arrivalDate: "mcy.arr",
    departureDate: "mcy.dep",
  },
  shiftSignups: {
    userId: "ss.user",
    shiftId: "ss.shift",
    orgId: "ss.org",
    canceledAt: "ss.canceled",
    waitlistedAt: "ss.waitlisted",
  },
  shifts: { id: "s.id", orgId: "s.org", year: "s.year" },
}));

vi.mock("@playa-os/db/client", () => {
  function chain() {
    const c: Record<string, unknown> = {};
    const step = () => c;
    c.from = step;
    c.innerJoin = step;
    c.where = () => Promise.resolve(mockSelectResults.shift() ?? []);
    return c;
  }
  return { dbAdmin: { select: () => chain() } };
});

vi.mock("./active-year", () => ({ getActiveYear: (...a: unknown[]) => mockGetActiveYear(...a) }));

import { getGroupDashboard } from "./member-groups-dashboard";

beforeEach(() => {
  vi.clearAllMocks();
  mockSelectResults.length = 0;
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
});

describe("getGroupDashboard", () => {
  it("maps a leader-ingested member (registered, no account) into the dashboard", async () => {
    mockSelectResults.push(
      [
        {
          profileId: "p-1",
          membershipStatus: "active",
          role: "member",
          name: "Ingested Member",
          firstName: "Ingested",
          lastName: "Member",
          email: "new@example.com",
          phone: null,
          emergencyContactName: null,
          emergencyContactPhone: null,
          tshirtSize: null,
          invitedAt: null,
          supabaseUserId: null,
        },
      ],
      [],
      [],
    );

    const result = await getGroupDashboard("group-1", "org-1");

    expect(result.members).toHaveLength(1);
    expect(result.members[0]).toMatchObject({ profileId: "p-1", accountState: "no_account" });
  });

  it("never filters on profiles.status — that is what hides leader-ingested members", async () => {
    // Guards the invariant STATICALLY, because the db mock returns canned rows regardless
    // of the WHERE clause and so cannot detect a predicate being added.
    //
    // The camp-wide readiness query filters `status IN ('active','approved')`, and
    // leader-ingested members are created `registered` — so adding any profile-status
    // predicate here would make every member a leader added invisible in the leader's own
    // dashboard. Membership status is the correct filter; profile status is not.
    //
    // Resolved against this file's own directory, not `process.cwd()`. The cwd form
    // hardcoded a repo-root-relative path, so it only worked when vitest happened to run
    // from the repo root — `pnpm --filter @playa-os/portal-data test` sets cwd to the
    // package, which doubled the path into `packages/portal-data/packages/portal-data/…`
    // and failed with ENOENT. The module under test is a sibling of this file in every cwd.
    const src = readFileSync(resolve(import.meta.dirname, "member-groups-dashboard.ts"), "utf8");
    const queryBody = src.slice(src.indexOf("export async function getGroupDashboard"));

    expect(queryBody).not.toMatch(/profiles\.status/);
    expect(queryBody).toContain("eq(memberGroupMembers.status,");
  });

  it("reports every blank leader-trackable field as missing", async () => {
    mockSelectResults.push(
      [
        {
          profileId: "p-1",
          membershipStatus: "active",
          role: "member",
          name: "A",
          firstName: "A",
          lastName: "B",
          email: "a@b.com",
          phone: "555",
          emergencyContactName: null,
          // Whitespace must count as missing — `""` and "  " are not nullish, so a
          // nullish check alone would report a blanked field as filled in.
          emergencyContactPhone: "   ",
          tshirtSize: "L",
          invitedAt: null,
          supabaseUserId: "sb-1",
        },
      ],
      [{ userId: "p-1", arrivalDate: "2026-08-25", departureDate: null }],
      [],
    );

    const result = await getGroupDashboard("group-1", "org-1");

    expect(result.members[0].missingFields).toEqual(
      expect.arrayContaining(["emergencyContactName", "emergencyContactPhone", "departureDate"]),
    );
    expect(result.members[0].missingFields).not.toContain("phone");
    expect(result.members[0].missingFields).not.toContain("arrivalDate");
    expect(result.incompleteCount).toBe(1);
  });

  it("counts shifts per member and flags those with none", async () => {
    mockSelectResults.push(
      [
        {
          profileId: "p-1",
          membershipStatus: "active",
          role: "member",
          name: "Has Shifts",
          firstName: "H",
          lastName: "S",
          email: "h@s.com",
          phone: "5",
          emergencyContactName: "E",
          emergencyContactPhone: "6",
          tshirtSize: "M",
          invitedAt: null,
          supabaseUserId: "sb-1",
        },
        {
          profileId: "p-2",
          membershipStatus: "active",
          role: "member",
          name: "No Shifts",
          firstName: "N",
          lastName: "S",
          email: "n@s.com",
          phone: "5",
          emergencyContactName: "E",
          emergencyContactPhone: "6",
          tshirtSize: "M",
          invitedAt: null,
          supabaseUserId: "sb-2",
        },
      ],
      [
        { userId: "p-1", arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
        { userId: "p-2", arrivalDate: "2026-08-25", departureDate: "2026-09-02" },
      ],
      [{ userId: "p-1" }, { userId: "p-1" }],
    );

    const result = await getGroupDashboard("group-1", "org-1");

    expect(result.members.find((m) => m.profileId === "p-1")?.shiftCount).toBe(2);
    expect(result.members.find((m) => m.profileId === "p-2")?.shiftCount).toBe(0);
    expect(result.noShiftCount).toBe(1);
  });

  it("derives account state from real signals, not profile status", async () => {
    mockSelectResults.push(
      [
        {
          profileId: "p-1",
          membershipStatus: "active",
          role: "member",
          name: "Invited",
          firstName: "I",
          lastName: "N",
          email: "i@n.com",
          phone: "5",
          emergencyContactName: "E",
          emergencyContactPhone: "6",
          tshirtSize: "M",
          invitedAt: "2026-07-01T00:00:00Z",
          supabaseUserId: null,
        },
      ],
      [],
      [],
    );

    const result = await getGroupDashboard("group-1", "org-1");
    expect(result.members[0].accountState).toBe("invited");
  });

  it("returns empty without querying further when the group has no active members", async () => {
    mockSelectResults.push([]);

    await expect(getGroupDashboard("group-1", "org-1")).resolves.toEqual({
      members: [],
      incompleteCount: 0,
      noShiftCount: 0,
    });
    // The camp-year and signup queries must not run for an empty roster.
    expect(mockGetActiveYear).not.toHaveBeenCalled();
  });
});
