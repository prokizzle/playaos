import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  HEADCOUNT_ATTENDEE_ROLES,
  hasUnknownTravelDates,
  isPresentOnDate,
  listAttendeesMissingTravelDates,
  summarizeMissingTravelDates,
} from "./travel-dates";

interface SupabaseResponse {
  data: unknown | null;
  error: { message: string } | null;
}

/**
 * Records every filter applied to a query so the tests can assert on the exact
 * predicate set — the whole point of this helper is that it matches the
 * `attendees` CTE in migration 00292, and only the filters prove that.
 */
class QueryMock {
  readonly calls: Array<{ method: string; args: unknown[] }> = [];

  constructor(private readonly response: SupabaseResponse) {}

  private record(method: string, args: unknown[]) {
    this.calls.push({ method, args });
    return this;
  }

  select = (...args: unknown[]) => this.record("select", args);
  eq = (...args: unknown[]) => this.record("eq", args);
  in = (...args: unknown[]) => this.record("in", args);
  order = (...args: unknown[]) => this.record("order", args);

  // Awaiting the builder resolves it, exactly like PostgREST's thenable.
  // biome-ignore lint/suspicious/noThenProperty: deliberately mimics the PostgREST query builder
  then<TResult1, TResult2>(
    onfulfilled?: ((value: SupabaseResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.response).then(onfulfilled, onrejected);
  }

  filterArgs(method: "eq" | "in") {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }
}

function setupSupabase(byTable: Record<string, SupabaseResponse>) {
  const builders: Record<string, QueryMock> = {};
  const from = vi.fn((table: string) => {
    const builder = new QueryMock(byTable[table] ?? { data: [], error: null });
    builders[table] = builder;
    return builder;
  });
  return { supabase: { from } as never, builders, from };
}

const CAMP_YEAR_ROWS = [
  { user_id: "u1", arrival_date: null, departure_date: null },
  { user_id: "u2", arrival_date: "2026-08-25", departure_date: null },
  { user_id: "u3", arrival_date: "2026-08-25", departure_date: "2026-09-01" },
];

const PROFILE_ROWS = [
  { id: "u1", email: "one@test.com", first_name: "One", name: "One Camper" },
  { id: "u2", email: "two@test.com", first_name: "Two", name: "Two Camper" },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listAttendeesMissingTravelDates", () => {
  it("filters camp years to the requested year and attendance_response = attending", async () => {
    const { supabase, builders } = setupSupabase({
      member_camp_years: { data: CAMP_YEAR_ROWS, error: null },
      profiles: { data: PROFILE_ROWS, error: null },
    });

    await listAttendeesMissingTravelDates(supabase, 2026);

    expect(builders.member_camp_years.filterArgs("eq")).toEqual([
      ["year", 2026],
      ["attendance_response", "attending"],
    ]);
  });

  it("restricts profiles to member and admin roles", async () => {
    const { supabase, builders } = setupSupabase({
      member_camp_years: { data: CAMP_YEAR_ROWS, error: null },
      profiles: { data: PROFILE_ROWS, error: null },
    });

    await listAttendeesMissingTravelDates(supabase, 2026);

    expect(builders.profiles.filterArgs("in")).toEqual([
      ["id", ["u1", "u2"]],
      ["role", [...HEADCOUNT_ATTENDEE_ROLES]],
    ]);
  });

  it("returns only members missing an arrival or departure date", async () => {
    const { supabase } = setupSupabase({
      member_camp_years: { data: CAMP_YEAR_ROWS, error: null },
      profiles: { data: PROFILE_ROWS, error: null },
    });

    const result = await listAttendeesMissingTravelDates(supabase, 2026);

    expect(result.members?.map((m) => m.id)).toEqual(["u1", "u2"]);
    expect(result.members?.[1]).toMatchObject({
      arrival_date: "2026-08-25",
      departure_date: null,
    });
  });

  it("drops camp-year rows whose profile is filtered out by role", async () => {
    const { supabase } = setupSupabase({
      member_camp_years: { data: CAMP_YEAR_ROWS, error: null },
      // u2 is an applicant, so the role filter excludes it server-side.
      profiles: { data: [PROFILE_ROWS[0]], error: null },
    });

    const result = await listAttendeesMissingTravelDates(supabase, 2026);

    expect(result.members?.map((m) => m.id)).toEqual(["u1"]);
  });

  it("skips the profiles query when nobody is missing dates", async () => {
    const { supabase, from } = setupSupabase({
      member_camp_years: { data: [CAMP_YEAR_ROWS[2]], error: null },
    });

    const result = await listAttendeesMissingTravelDates(supabase, 2026);

    expect(result).toEqual({ members: [] });
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalledWith("profiles");
  });

  it("surfaces a camp-year query failure instead of reporting an empty roster", async () => {
    const { supabase } = setupSupabase({
      member_camp_years: { data: null, error: { message: "camp years exploded" } },
    });

    const result = await listAttendeesMissingTravelDates(supabase, 2026);

    expect(result).toEqual({ error: "camp years exploded" });
    expect(result.members).toBeUndefined();
  });

  it("surfaces a profiles query failure", async () => {
    const { supabase } = setupSupabase({
      member_camp_years: { data: CAMP_YEAR_ROWS, error: null },
      profiles: { data: null, error: { message: "profiles exploded" } },
    });

    const result = await listAttendeesMissingTravelDates(supabase, 2026);

    expect(result).toEqual({ error: "profiles exploded" });
  });
});

describe("isPresentOnDate", () => {
  const stay = { arrival_date: "2026-08-25", departure_date: "2026-09-01" };

  it("counts the arrival and departure days as present", () => {
    expect(isPresentOnDate(stay, "2026-08-25")).toBe(true);
    expect(isPresentOnDate(stay, "2026-09-01")).toBe(true);
  });

  it("counts a day inside the stay as present", () => {
    expect(isPresentOnDate(stay, "2026-08-28")).toBe(true);
  });

  it("excludes days outside the stay", () => {
    expect(isPresentOnDate(stay, "2026-08-24")).toBe(false);
    expect(isPresentOnDate(stay, "2026-09-02")).toBe(false);
  });

  // The regression this replaces: chained PostgREST .or() calls made every
  // date-less member present on every day of camp.
  it("never counts a member with an unknown date as present", () => {
    for (const date of ["2026-08-18", "2026-08-28", "2026-09-04"]) {
      expect(isPresentOnDate({ arrival_date: null, departure_date: "2026-09-01" }, date)).toBe(false);
      expect(isPresentOnDate({ arrival_date: "2026-08-25", departure_date: null }, date)).toBe(false);
      expect(isPresentOnDate({ arrival_date: null, departure_date: null }, date)).toBe(false);
    }
  });
});

describe("hasUnknownTravelDates", () => {
  it.each([
    [{ arrival_date: null, departure_date: null }, true],
    [{ arrival_date: "2026-08-25", departure_date: null }, true],
    [{ arrival_date: null, departure_date: "2026-09-01" }, true],
    [{ arrival_date: "2026-08-25", departure_date: "2026-09-01" }, false],
  ])("returns %o -> %s", (dates, expected) => {
    expect(hasUnknownTravelDates(dates)).toBe(expected);
  });
});

describe("summarizeMissingTravelDates", () => {
  it("counts missing-both once in the total, not twice", () => {
    const summary = summarizeMissingTravelDates([
      { id: "a", email: "", first_name: null, name: null, arrival_date: null, departure_date: null },
      { id: "b", email: "", first_name: null, name: null, arrival_date: "2026-08-25", departure_date: null },
      { id: "c", email: "", first_name: null, name: null, arrival_date: null, departure_date: "2026-09-01" },
    ]);

    expect(summary).toEqual({ total: 3, missingArrival: 2, missingDeparture: 2, missingBoth: 1 });
    // Adding the per-column figures double-counts anyone missing both, which is
    // why the total is reported separately rather than derived from them.
    expect(summary.missingArrival + summary.missingDeparture).not.toBe(summary.total);
  });

  // `total` is just the input length, so callers holding a wider population must
  // filter first. Passing every attendee reports the whole camp as missing dates.
  it("reports the input length as total, so callers must pass an already-filtered roster", () => {
    const everyone = [
      { id: "a", email: "", first_name: null, name: null, arrival_date: null, departure_date: null },
      { id: "b", email: "", first_name: null, name: null, arrival_date: "2026-08-25", departure_date: "2026-09-01" },
      { id: "c", email: "", first_name: null, name: null, arrival_date: "2026-08-25", departure_date: "2026-09-01" },
    ];

    expect(summarizeMissingTravelDates(everyone).total).toBe(3);
    expect(summarizeMissingTravelDates(everyone.filter(hasUnknownTravelDates)).total).toBe(1);
  });
});
