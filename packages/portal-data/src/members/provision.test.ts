import { describe, expect, it } from "vitest";

import { provisionMembership, shouldCreateMemberCampYear } from "./provision";

/** Minimal drizzle-shaped mock: first insert is profiles, second (if any) is member_camp_years. */
function createDb(opts: { profileInsertReturns?: Array<{ id: string }>; existingProfile?: { id: string } | null }) {
  const campYearInserts: unknown[] = [];
  let profileInsertCount = 0;

  const db = {
    insert: () => ({
      values: (values: unknown) => {
        profileInsertCount += 1;
        if (profileInsertCount === 1) {
          return {
            onConflictDoNothing: () => ({
              returning: () => Promise.resolve(opts.profileInsertReturns ?? [{ id: "profile-new" }]),
            }),
          };
        }
        campYearInserts.push(values);
        return {
          onConflictDoNothing: () => Promise.resolve(undefined),
        };
      },
    }),
    query: {
      profiles: {
        findFirst: () => Promise.resolve(opts.existingProfile ?? null),
      },
    },
  };

  return { db: db as never, campYearInserts };
}

const BASE_INPUT = {
  supabaseUserId: "sb-1",
  email: "buyer@example.com",
  firstName: "Pat",
  lastName: "Camper",
  orgId: "org-1",
} as const;

describe("shouldCreateMemberCampYear", () => {
  it("requires an active year and a member-tier role with an active or registered status", () => {
    expect(shouldCreateMemberCampYear("member", "active", 2026)).toBe(true);
    expect(shouldCreateMemberCampYear("admin", "registered", 2026)).toBe(true);
    expect(shouldCreateMemberCampYear("super_admin", "active", 2026)).toBe(true);
  });

  it("skips invite_sent and applicant statuses even when a year is provided", () => {
    // Givebutter auto-link uses invite_sent — camp year is created later by gates.
    expect(shouldCreateMemberCampYear("member", "invite_sent", 2026)).toBe(false);
    expect(shouldCreateMemberCampYear("member", "applicant", 2026)).toBe(false);
  });

  it("skips non-member roles and missing years", () => {
    expect(shouldCreateMemberCampYear("applicant", "active", 2026)).toBe(false);
    expect(shouldCreateMemberCampYear("member", "active", null)).toBe(false);
    expect(shouldCreateMemberCampYear("member", "active", undefined)).toBe(false);
  });
});

describe("provisionMembership", () => {
  it("returns the inserted profile id and writes a camp year for active members", async () => {
    const { db, campYearInserts } = createDb({ profileInsertReturns: [{ id: "profile-new" }] });

    const result = await provisionMembership(db, {
      ...BASE_INPUT,
      role: "member",
      status: "active",
      activeYear: 2026,
    });

    expect(result).toEqual({ profileId: "profile-new" });
    expect(campYearInserts).toEqual([{ userId: "profile-new", year: 2026, orgId: "org-1" }]);
  });

  it("does not write a camp year for invite_sent profiles", async () => {
    const { db, campYearInserts } = createDb({ profileInsertReturns: [{ id: "profile-linked" }] });

    await provisionMembership(db, {
      ...BASE_INPUT,
      role: "member",
      status: "invite_sent",
      activeYear: 2026,
    });

    expect(campYearInserts).toEqual([]);
  });

  it("resolves the existing profile id on insert conflict and still gates camp year creation", async () => {
    const { db, campYearInserts } = createDb({
      profileInsertReturns: [],
      existingProfile: { id: "profile-existing" },
    });

    const result = await provisionMembership(db, {
      ...BASE_INPUT,
      role: "member",
      status: "registered",
      activeYear: 2026,
    });

    expect(result).toEqual({ profileId: "profile-existing" });
    expect(campYearInserts).toEqual([{ userId: "profile-existing", year: 2026, orgId: "org-1" }]);
  });

  it("throws when the insert conflicted but no profile row exists for the auth link", async () => {
    const { db } = createDb({ profileInsertReturns: [], existingProfile: null });

    await expect(
      provisionMembership(db, {
        ...BASE_INPUT,
        role: "member",
        status: "invite_sent",
      }),
    ).rejects.toThrow("provisionMembership: insert conflict but no existing profile found");
  });
});
