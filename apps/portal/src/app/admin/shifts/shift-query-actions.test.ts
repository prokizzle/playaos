import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { mocks, resetMockDefaults, TOKEN } from "./shift-actions.test-harness";
import {
  fetchRosterWithQuotas,
  getAvailableMembersForShift,
  getAvailableSheltersForShift,
  getShelterMatesForShift,
  getUnassignedMembers,
} from "./shift-query-actions";

describe("getAvailableMembersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("offers only the rendered event's active participants, with their event travel dates", async () => {
    mocks.requireShiftReadScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2025, eventId: "event-a" },
    });
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", email: null, dietaryRestrictions: null, shiftCapabilities: null },
      { id: "u-2", name: "Bob", email: null, dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    // event_participations: only u-1 is an active participant of event-a
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-02" },
    ]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-28");

    expect(result.members.map((m) => m.id)).toEqual(["u-1"]);
    expect(result.members[0]).toMatchObject({ arrival_date: "2025-08-20", departure_date: "2025-09-02" });
    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[1][0]);
    expect(where.sql).toContain('"event_participations"."event_id"');
    expect(where.params).toContain("event-a");
    // Bounded by the one event's participants, not an IN list of every org member (Copilot #2298).
    expect(where.sql).not.toContain('"event_participations"."profile_id" in');
    expect(where.params).not.toContain("u-2");
  });

  it("returns available members filtered by travel dates", async () => {
    // First select: members query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: "Alice", email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
      { id: "m-2", name: "Bob", email: "bob@test.com", dietaryRestrictions: ["vegan"], shiftCapabilities: ["lead"] },
    ]);
    // Second select: campYears query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "m-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "m-2", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    // Alice is available (arrives 8/20), Bob is NOT (arrives 8/28, shift is 8/25)
    expect(result.members).toHaveLength(1);
    expect(result.members[0].id).toBe("m-1");
    expect(result.members[0].name).toBe("Alice");
  });

  it("includes members with no travel dates", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: "Alice", email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    // No camp year records
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    expect(result.members).toHaveLength(1);
    expect(result.members[0].arrival_date).toBeNull();
    expect(result.members[0].departure_date).toBeNull();
  });

  it("returns empty array when no members match", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    expect(result.members).toHaveLength(0);
  });

  it("maps dietary restrictions and shift capabilities", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        id: "m-1",
        name: "Alice",
        email: "alice@test.com",
        dietaryRestrictions: ["vegan"],
        shiftCapabilities: ["grill_master"],
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "m-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    expect(result.members[0].dietary_restrictions).toEqual(["vegan"]);
    expect(result.members[0].shift_capabilities).toEqual(["grill_master"]);
  });

  it("uses 'Unknown' for null member names", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: null, email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    expect(result.members[0].name).toBe("Unknown");
  });
});

describe("getAvailableSheltersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("reads the rendered event's shelters, not the year's (Copilot #2298)", async () => {
    mocks.requireShiftReadScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2025, eventId: "event-a" },
    });
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    // Event-owned shelters may carry no year, so the event id alone decides.
    expect(where.sql).toContain('"shelters"."event_id" = $');
    expect(where.sql).not.toContain('"shelters"."year"');
    expect(where.params).toContain("event-a");
  });

  it("joins occupant profiles within the caller's org only (Copilot #2298)", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    const profileJoin = mocks.mockLeftJoin.mock.calls
      .map(([, on]) => new PgDialect().sqlToQuery(on))
      .find((q) => q.sql.includes('"profiles"."id"'));
    expect(profileJoin?.sql).toContain('"profiles"."org_id" = $');
    expect(profileJoin?.params).toContain("org-1");
  });

  it("limits the annual scope to that year's untagged shelters", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    expect(where.sql).toContain('"shelters"."year" = $');
    expect(where.sql).toContain('"shelters"."event_id" is null');
    expect(where.params).toContain(2025);
  });

  it("returns shelters with member availability", async () => {
    // shelterRows query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // campYears query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].id).toBe("s-1");
    expect(result.shelters[0].name).toBe("Cabin A");
    expect(result.shelters[0].members).toHaveLength(1);
    expect(result.shelters[0].members[0].available).toBe(true);
    expect(result.shelters[0].allAvailable).toBe(true);
    expect(result.shelters[0].availableCount).toBe(1);
  });

  it("marks members unavailable when outside travel dates", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // Member arrives after shift date
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(false);
    expect(result.shelters[0].allAvailable).toBe(false);
    expect(result.shelters[0].availableCount).toBe(0);
  });

  it("skips inactive profiles", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "inactive",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    // Shelter should be filtered out since it has no active members
    expect(result.shelters).toHaveLength(0);
  });

  it("skips rows without assignment userId", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: null,
        profileId: null,
        profileName: null,
        profileStatus: null,
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });

  it("groups multiple members under the same shelter", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-2",
        profileId: "p-2",
        profileName: "Bob",
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].members).toHaveLength(2);
  });

  it("returns empty when no shelters have occupants", async () => {
    // orderBy is chained after where on the shelterRows query
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });
});

describe("getUnassignedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns members without shift signups", async () => {
    // signupRows query
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // members query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
      { id: "u-2", name: "Bob", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    // campYears query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getUnassignedMembers(TOKEN);

    // Only Bob should be returned (Alice already has signups)
    expect(result.members).toHaveLength(1);
    expect(result.members[0].id).toBe("u-2");
    expect(result.members[0].name).toBe("Bob");
    expect(result.members[0].arrival_date).toBe("2025-08-20");
  });

  it("returns all members when none have signups", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]); // no signups
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]); // no campYears

    const result = await getUnassignedMembers(TOKEN);

    expect(result.members).toHaveLength(1);
    expect(result.members[0].arrival_date).toBeNull();
    expect(result.members[0].departure_date).toBeNull();
  });

  it("returns empty when all members have signups", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getUnassignedMembers(TOKEN);

    expect(result.members).toHaveLength(0);
  });

  it("includes dietary restrictions and shift capabilities", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: ["vegan"], shiftCapabilities: ["lead"] },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getUnassignedMembers(TOKEN);

    expect(result.members[0].dietary_restrictions).toEqual(["vegan"]);
    expect(result.members[0].shift_capabilities).toEqual(["lead"]);
  });
});

/** Collect every bound parameter value out of a Drizzle where-clause. */
function whereParams(clause: unknown): unknown[] {
  const found: unknown[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const record = node as Record<string, unknown>;
    if ("value" in record) found.push(record.value);
    for (const value of Object.values(record)) {
      if (Array.isArray(value)) value.forEach(walk);
      else walk(value);
    }
  };
  walk(clause);
  return found;
}

describe("getShelterMatesForShift", () => {
  // Derived from the current year so it can never coincide with it — a hardcoded
  // year would make the "not the current year" assertion vacuous in that year.
  const CURRENT_YEAR = new Date().getFullYear();
  const SHIFT_YEAR = CURRENT_YEAR - 5;

  /** Queue the shift-year lookup that every call issues first (PLA-371). */
  function queueShiftYear(year: number = SHIFT_YEAR) {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ year, eventId: null }]);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    // The rendered scope is the annual path of the shift's year.
    mocks.requireShiftReadScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: SHIFT_YEAR },
    });
  });

  it("reads another event's shift as missing", async () => {
    mocks.requireShiftReadScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: SHIFT_YEAR, eventId: "event-a" },
    });
    mocks.mockSelectWhere.mockResolvedValueOnce([{ year: SHIFT_YEAR, eventId: "event-b" }]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result).toEqual({ shelterMates: [], signedUpUserIds: [] });
    expect(mocks.mockSelectWhere).toHaveBeenCalledTimes(1);
  });

  it("returns empty when no existing signups", async () => {
    queueShiftYear();
    // existingSignups query
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result.shelterMates).toHaveLength(0);
    expect(result.signedUpUserIds).toHaveLength(0);
  });

  it("returns empty when signed-up users have no shelters", async () => {
    queueShiftYear();
    // existingSignups
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // signedUpShelters
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result.shelterMates).toHaveLength(0);
    expect(result.signedUpUserIds).toEqual(["u-1"]);
  });

  it("returns shelter mates who are not already signed up", async () => {
    queueShiftYear();
    // existingSignups
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // signedUpShelters
    mocks.mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    // shelterMateRows
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        userId: "u-2",
        shelterId: "s-1",
        shelterName: "Cabin A",
        profileId: "p-2",
        profileName: "Bob",
        profileEmail: "bob@test.com",
        profileStatus: "active",
      },
    ]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result.shelterMates).toHaveLength(1);
    expect(result.shelterMates[0].user_id).toBe("u-2");
    expect(result.shelterMates[0].profile?.name).toBe("Bob");
    expect(result.shelterMates[0].shelter_name).toBe("Cabin A");
    expect(result.signedUpUserIds).toEqual(["u-1"]);
  });

  it("returns empty when the shift is not in this org", async () => {
    // Shift-year lookup finds nothing — a shift id from another org.
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift(TOKEN, "shift-other-org");

    expect(result).toEqual({ shelterMates: [], signedUpUserIds: [] });
    // Only the shift lookup ran; no shelter queries were issued.
    expect(mocks.mockSelectWhere).toHaveBeenCalledTimes(1);
  });

  it("constrains both shelter queries to the shift's year, not the current one", async () => {
    // A past-year shift: shelter assignments from any other camp year must not leak in.
    queueShiftYear(SHIFT_YEAR);
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await getShelterMatesForShift(TOKEN, "shift-1");

    // call 0 = shift-year lookup, 1 = existing signups,
    // 2 = shelters of signed-up users, 3 = shelter mates.
    expect(whereParams(mocks.mockSelectWhere.mock.calls[2][0])).toContain(SHIFT_YEAR);
    expect(whereParams(mocks.mockSelectWhere.mock.calls[3][0])).toContain(SHIFT_YEAR);
    expect(whereParams(mocks.mockSelectWhere.mock.calls[2][0])).not.toContain(CURRENT_YEAR);
  });

  it("excludes inactive shelter mates", async () => {
    queueShiftYear();
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    // SQL now filters by profiles.status = 'active', so inactive members
    // are excluded at the DB level — the query returns an empty result set
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result.shelterMates).toHaveLength(0);
  });

  it("handles null profile name and shelter name", async () => {
    queueShiftYear();
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        userId: "u-2",
        shelterId: "s-1",
        shelterName: null,
        profileId: "p-2",
        profileName: null,
        profileEmail: "bob@test.com",
        profileStatus: "active",
      },
    ]);

    const result = await getShelterMatesForShift(TOKEN, "shift-1");

    expect(result.shelterMates[0].profile?.name).toBe("Unknown");
    expect(result.shelterMates[0].shelter_name).toBe("Unknown");
  });
});

describe("fetchRosterWithQuotas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    // org query (minMemberShifts) is always first
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]);
  });

  it("groups the roster by the rendered event's shelter placements (Copilot #2298)", async () => {
    mocks.requireShiftReadScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2025, eventId: "event-a" },
    });
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await fetchRosterWithQuotas(TOKEN);

    // calls[0] org, [1] members, [2] shelter assignments.
    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[2][0]);
    expect(where.sql).toContain('"shelters"."event_id" = $');
    expect(where.sql).toContain('"shelter_assignments"."event_id" = $');
    expect(where.sql).not.toContain('"shelters"."year"');
    expect(where.params.filter((p) => p === "event-a")).toHaveLength(2);
  });

  it("scopes every roster join to orgId, not just the WHERE clause", async () => {
    // fetchRosterWithQuotas runs on dbAdmin, which bypasses RLS. Filtering only in
    // the WHERE lets a shift_signups row that points at another org's shift join
    // that org's shift/shift_type straight into the roster. Asserting on rendered
    // SQL rather than the chain-mock's call count, because the mock returns the
    // same chain regardless of what predicate it was handed.
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await fetchRosterWithQuotas(TOKEN);

    const dialect = new PgDialect();
    const joinConditions = mocks.mockInnerJoin.mock.calls.map(([, condition]) => dialect.sqlToQuery(condition).sql);

    expect(joinConditions.length).toBeGreaterThan(0);
    for (const sql of joinConditions) {
      expect(sql).toContain("org_id");
    }
  });

  it("returns roster grouped by shelter", async () => {
    // members query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // shelterAssignmentRows query
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", shelterId: "s-1", shelterName: "Cabin A" }]);
    // signupRows query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Service Shift" },
    ]);
    // campYears query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster).toBeDefined();
    expect(result.roster!.length).toBeGreaterThanOrEqual(1);

    // Alice should be under Cabin A
    const cabinA = result.roster!.find((r) => r.shelterName === "Cabin A");
    expect(cabinA).toBeDefined();
    expect(cabinA!.members[0].name).toBe("Alice");

    // Bob should be under null shelter (no assignment)
    const unassigned = result.roster!.find((r) => r.shelterId === null);
    expect(unassigned).toBeDefined();
    expect(unassigned!.members[0].name).toBe("Bob");
  });

  it("returns empty roster when no active members", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster).toEqual([]);
  });

  it("queries confirmed AND completed signups, not confirmed alone (PLA-372)", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await fetchRosterWithQuotas(TOKEN);

    // call 0 = org, 1 = members, 2 = shelter assignments, 3 = signups.
    // A confirmed-only filter dropped `completed` — the fulfilled end state — so
    // members who had worked their shifts were counted short of the quota.
    const params = whereParams(mocks.mockSelectWhere.mock.calls[3][0]);
    expect(params).toContain("confirmed");
    expect(params).toContain("completed");
    expect(params).not.toContain("no_show");
    expect(params).not.toContain("signed_up");
  });

  it("counts a member whose shifts are all completed as meeting the quota", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "completed", shiftYear: 2026, shiftTypeName: "Service Shift" },
      { userId: "u-1", status: "completed", shiftYear: 2026, shiftTypeName: "Gate" },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    // minMemberShifts is 0 in this suite, so isComplete is trivially true —
    // totalCompleted is the assertion that catches the undercount.
    const alice = result.roster?.flatMap((r) => r.members).find((m) => m.name === "Alice");
    expect(alice?.quota.totalCompleted).toBe(2);
    expect(alice?.quota.completedShiftTypes).toEqual([
      { typeName: "Gate", count: 1 },
      { typeName: "Service Shift", count: 1 },
    ]);
  });

  it("sorts named shelters before null shelter", async () => {
    // members query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // shelter assignments: only u-1 has a shelter
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", shelterId: "s-1", shelterName: "Zebra Tent" }]);
    // signupRows
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // campYears
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster).toBeDefined();
    // Named shelter should come first, null last
    const lastEntry = result.roster![result.roster!.length - 1];
    expect(lastEntry.shelterId).toBeNull();
  });

  it("computes quota status for members", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // Alice has a service shift and a dinner shift
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Service Shift" },
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Dinner Prep" },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    const alice = result.roster![0].members[0];
    expect(alice.quota.isComplete).toBe(true);
    expect(alice.quota.totalCompleted).toBe(2);
  });

  it("uses 'Unknown' for null member name", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: null }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster![0].members[0].name).toBe("Unknown");
  });

  it("includes travel dates from camp years", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster![0].members[0].arrival_date).toBe("2025-08-20");
    expect(result.roster![0].members[0].departure_date).toBe("2025-09-01");
  });
});

describe("getAvailableSheltersForShift – fallback branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("uses 'Unnamed Shelter' for null shelter name", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: null,
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].name).toBe("Unnamed Shelter");
  });

  it("uses 'Unknown' for null profile name in shelter", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: null,
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters[0].members[0].name).toBe("Unknown");
  });

  it("skips rows without profileId", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: null,
        profileName: null,
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });

  it("includes reason for unavailable members", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(false);
    expect(result.shelters[0].members[0].reason).toBe("Member arrives after this shift date");
  });

  it("does not include reason for available members", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(true);
    expect(result.shelters[0].members[0].reason).toBeUndefined();
  });

  it("handles members with no camp year travel data", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // No camp year records
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift(TOKEN, "2025-08-25");

    // With no dates, validateShiftAssignment returns valid
    expect(result.shelters[0].members[0].available).toBe(true);
  });
});

describe("getUnassignedMembers – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("handles empty memberIds (skips campYears query)", async () => {
    // signupRows
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // members — empty
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // campYears should NOT be queried when memberIds is empty

    const result = await getUnassignedMembers(TOKEN);

    expect(result.members).toHaveLength(0);
    // Only 2 select queries should be made (signups + members), not 3
    expect(mocks.mockSelectWhere).toHaveBeenCalledTimes(2);
  });
});

describe("getAvailableMembersForShift – empty memberIds branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("skips campYears query when no members found", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift(TOKEN, "2025-08-25");

    expect(result.members).toHaveLength(0);
    // Only 1 select query for members; campYears query is skipped
    expect(mocks.mockSelectWhere).toHaveBeenCalledTimes(1);
  });
});

describe("fetchRosterWithQuotas – sorting branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("sorts shelters with null names correctly", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
      { id: "u-3", name: "Charlie" },
    ]);
    // shelter assignments: two different shelters plus one unassigned
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-2", shelterName: "Beta" },
      { userId: "u-2", shelterId: "s-1", shelterName: "Alpha" },
    ]);
    // signupRows
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // campYears
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster).toBeDefined();
    // Alpha first, Beta second, null last
    expect(result.roster![0].shelterName).toBe("Alpha");
    expect(result.roster![1].shelterName).toBe("Beta");
    expect(result.roster![2].shelterId).toBeNull();
  });

  it("sorts members alphabetically within shelters", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Zara" },
      { id: "u-2", name: "Alice" },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-1", shelterName: "Cabin" },
      { userId: "u-2", shelterId: "s-1", shelterName: "Cabin" },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster![0].members[0].name).toBe("Alice");
    expect(result.roster![0].members[1].name).toBe("Zara");
  });

  it("handles null shelter name in sort comparison", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // Both assigned to shelters but one has null name
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-1", shelterName: null },
      { userId: "u-2", shelterId: "s-2", shelterName: "Beta" },
    ]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster).toBeDefined();
    expect(result.roster!.length).toBe(2);
  });

  it("includes quota status 'none' for members with no signups", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]); // no signups
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster![0].members[0].quota.isComplete).toBe(true); // minRequired=0 → quota satisfied
    expect(result.roster![0].members[0].quota.status).toBe("none"); // 0 shifts → none regardless of minimum
    expect(result.roster![0].members[0].quota.totalCompleted).toBe(0);
    expect(result.roster![0].members[0].quota.completedShiftTypes).toEqual([]);
  });

  it("returns null travel dates when member has no camp year", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]); // no campYears

    const result = await fetchRosterWithQuotas(TOKEN);

    expect(result.roster![0].members[0].arrival_date).toBeNull();
    expect(result.roster![0].members[0].departure_date).toBeNull();
  });
});
