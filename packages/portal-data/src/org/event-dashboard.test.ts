import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  selectResults: [] as unknown[][],
  listRequiredEventRequirements: vi.fn(),
  listEventRequirementCompletions: vi.fn(),
  listProfilesWithPriorAttendance: vi.fn(),
  loadEventComparisonYear: vi.fn(),
  loadEventShiftCoverage: vi.fn(),
}));

/** A Drizzle select chain that resolves to the next queued result, whatever is chained on it. */
function chain(result: unknown[]): unknown {
  const target = {
    // biome-ignore lint/suspicious/noThenProperty: mimics a thenable Drizzle query.
    then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return new Proxy(target, {
    get: (obj, prop) => (prop in obj ? obj[prop as keyof typeof obj] : () => chain(result)),
  });
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => chain(mocks.selectResults.shift() ?? []) },
}));

vi.mock("../members/event-requirement-status", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../members/event-requirement-status")>();
  return {
    resolveMemberEventRequirements: actual.resolveMemberEventRequirements,
    listRequiredEventRequirements: mocks.listRequiredEventRequirements,
    listEventRequirementCompletions: mocks.listEventRequirementCompletions,
    listProfilesWithPriorAttendance: mocks.listProfilesWithPriorAttendance,
    loadEventComparisonYear: mocks.loadEventComparisonYear,
  };
});

vi.mock("../shifts/event-coverage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../shifts/event-coverage")>();
  return { ...actual, loadEventShiftCoverage: mocks.loadEventShiftCoverage };
});

import { NotFoundError } from "@playa-os/portal-infra/errors/errors";

import {
  EVENT_REGISTRATION_STATUSES,
  type EventRosterEntry,
  filterEventRoster,
  getEventDashboardSummary,
  listEventDashboardRoster,
  loadEventRosterEntries,
  parseEventRosterFilter,
  ROSTER_PREP_FILTERS,
  ROSTER_SHIFT_FILTERS,
  ROSTER_STATUS_FILTERS,
  summarizeEventRoster,
} from "./event-dashboard";

const SCOPE = { orgId: "org-1", eventId: "event-a" };
const EVENT = {
  id: "event-a",
  name: "Festival A",
  status: "published",
  startDate: "2036-06-01",
  endDate: "2036-06-05",
  timezone: "America/Los_Angeles",
};

function entry(overrides: Partial<EventRosterEntry>): EventRosterEntry {
  return {
    participationId: "p",
    profileId: "u",
    name: "Name",
    email: null,
    status: "confirmed",
    attendanceResponse: "attending",
    prep: { applicable: 1, completed: 1, missing: [] },
    ready: true,
    activeShiftCount: 0,
    ...overrides,
  };
}

const ENTRIES: EventRosterEntry[] = [
  entry({ profileId: "ready-confirmed-shift", activeShiftCount: 2 }),
  entry({ profileId: "ready-confirmed" }),
  entry({
    profileId: "missing-confirmed",
    ready: false,
    prep: { applicable: 1, completed: 0, missing: [{ id: "r", title: "Orientation" }] },
  }),
  entry({ profileId: "missing-pending", status: "pending", ready: false }),
  entry({ profileId: "ready-waitlisted", status: "waitlisted" }),
  entry({ profileId: "declined", status: "declined", prep: null, ready: null }),
  entry({ profileId: "cancelled", status: "cancelled", prep: null, ready: null, activeShiftCount: 1 }),
  entry({ profileId: "legacy", status: "legacy_unknown", prep: null, ready: null }),
];

describe("summarizeEventRoster", () => {
  it("counts registrations per status, active readiness and staffing separately", () => {
    expect(summarizeEventRoster(ENTRIES, 1)).toEqual({
      registrations: {
        total: 8,
        active: 5,
        byStatus: { pending: 1, confirmed: 3, waitlisted: 1, declined: 1, cancelled: 1, legacy_unknown: 1 },
      },
      readiness: { population: 5, requiredItems: 1, noRequiredItems: false, ready: 3, missing: 2 },
      staffing: { confirmed: 3, confirmedWithoutShift: 2 },
    });
  });

  it("reconciles with the drilldown for every status, prep and shift filter", () => {
    const summary = summarizeEventRoster(ENTRIES, 1);
    for (const status of EVENT_REGISTRATION_STATUSES) {
      expect(filterEventRoster(ENTRIES, { status })).toHaveLength(summary.registrations.byStatus[status]);
    }
    expect(filterEventRoster(ENTRIES, { status: "all" })).toHaveLength(summary.registrations.total);
    expect(filterEventRoster(ENTRIES, { status: "active", prep: "ready" })).toHaveLength(summary.readiness.ready);
    expect(filterEventRoster(ENTRIES, { status: "active", prep: "missing" })).toHaveLength(summary.readiness.missing);
    expect(filterEventRoster(ENTRIES, { status: "confirmed", shift: "none" })).toHaveLength(
      summary.staffing.confirmedWithoutShift,
    );
    expect(summary.readiness.ready + summary.readiness.missing).toBe(summary.readiness.population);
  });

  it("partitions every status filter exactly into ready, missing and not-applicable", () => {
    for (const status of ROSTER_STATUS_FILTERS) {
      const all = filterEventRoster(ENTRIES, { status });
      const ready = filterEventRoster(ENTRIES, { status, prep: "ready" });
      const missing = filterEventRoster(ENTRIES, { status, prep: "missing" });
      const notApplicable = all.filter((row) => row.ready === null);
      expect(ready.length + missing.length + notApplicable.length).toBe(all.length);
      for (const shift of ROSTER_SHIFT_FILTERS) {
        for (const prep of ROSTER_PREP_FILTERS) {
          const narrowed = filterEventRoster(ENTRIES, { status, prep, shift });
          expect(narrowed.every((row) => all.includes(row))).toBe(true);
        }
      }
    }
  });

  it("reports an event without registrations or required items as empty, not as unready", () => {
    expect(summarizeEventRoster([], 0)).toMatchObject({
      registrations: { total: 0, active: 0 },
      readiness: { population: 0, requiredItems: 0, noRequiredItems: true, ready: 0, missing: 0 },
      staffing: { confirmed: 0, confirmedWithoutShift: 0 },
    });
  });
});

describe("parseEventRosterFilter", () => {
  it("reads known values and falls back to defaults", () => {
    expect(parseEventRosterFilter({ status: "pending", prep: "missing", shift: "none" })).toEqual({
      status: "pending",
      prep: "missing",
      shift: "none",
    });
    expect(parseEventRosterFilter({ status: ["waitlisted", "x"] }).status).toBe("waitlisted");
    expect(parseEventRosterFilter({ status: "everyone", prep: 3 })).toEqual({
      status: "active",
      prep: "all",
      shift: "all",
    });
  });
});

describe("loadEventRosterEntries", () => {
  beforeEach(() => {
    mocks.selectResults = [];
    for (const mock of Object.values(mocks)) if (typeof mock === "function") mock.mockReset();
    mocks.listEventRequirementCompletions.mockResolvedValue([]);
    mocks.listProfilesWithPriorAttendance.mockResolvedValue(new Set());
    mocks.loadEventComparisonYear.mockResolvedValue(2036);
    mocks.loadEventShiftCoverage.mockResolvedValue([]);
  });

  const participants = [
    {
      participationId: "pa",
      profileId: "returner",
      name: "R",
      email: null,
      status: "confirmed",
      attendanceResponse: null,
    },
    { participationId: "pb", profileId: "newbie", name: "N", email: null, status: "pending", attendanceResponse: null },
    { participationId: "pc", profileId: "gone", name: "G", email: null, status: "cancelled", attendanceResponse: null },
  ];

  const requirement = (id: string, firstTimerOnly: boolean, templateVersion = 1) => ({
    id,
    title: id,
    description: null,
    firstTimerOnly,
    completionMode: "self_attest" as const,
    templateVersion,
  });

  it("applies the first-timer rule and counts completions only at the current version", async () => {
    mocks.selectResults = [participants, [{ profileId: "returner", count: 1 }]];
    mocks.listRequiredEventRequirements.mockResolvedValue([
      requirement("orientation", false, 2),
      requirement("intro", true),
    ]);
    mocks.listEventRequirementCompletions.mockResolvedValue([
      { profileId: "returner", requirementId: "orientation", requirementVersion: 2 },
      { profileId: "newbie", requirementId: "orientation", requirementVersion: 1 },
      { profileId: "newbie", requirementId: "intro", requirementVersion: 1 },
    ]);
    mocks.listProfilesWithPriorAttendance.mockResolvedValue(new Set(["returner"]));

    const { entries, requiredItems } = await loadEventRosterEntries(SCOPE, EVENT);

    expect(requiredItems).toBe(2);
    expect(entries.find((row) => row.profileId === "returner")).toMatchObject({
      ready: true,
      prep: { applicable: 1, completed: 1, missing: [] },
      activeShiftCount: 1,
    });
    expect(entries.find((row) => row.profileId === "newbie")).toMatchObject({
      ready: false,
      prep: { applicable: 2, completed: 1, missing: [{ id: "orientation", title: "orientation" }] },
      activeShiftCount: 0,
    });
    expect(entries.find((row) => row.profileId === "gone")).toMatchObject({ prep: null, ready: null });
    expect(mocks.listProfilesWithPriorAttendance).toHaveBeenCalledWith({
      orgId: "org-1",
      startDate: "2036-06-01",
      comparisonYear: 2036,
    });
  });

  it("skips the prior-attendance lookup without first-timer items and makes everyone ready with none", async () => {
    mocks.selectResults = [participants, []];
    mocks.listRequiredEventRequirements.mockResolvedValue([]);

    const { entries, requiredItems } = await loadEventRosterEntries(SCOPE, EVENT);

    expect(requiredItems).toBe(0);
    expect(mocks.listProfilesWithPriorAttendance).not.toHaveBeenCalled();
    expect(entries.filter((row) => row.ready === true).map((row) => row.profileId)).toEqual(["returner", "newbie"]);
  });

  it("scopes requirement reads to the org and event", async () => {
    mocks.selectResults = [[], []];
    mocks.listRequiredEventRequirements.mockResolvedValue([]);

    await loadEventRosterEntries(SCOPE, EVENT);

    expect(mocks.listRequiredEventRequirements).toHaveBeenCalledWith("org-1", "event-a");
    expect(mocks.listEventRequirementCompletions).toHaveBeenCalledWith("org-1", "event-a");
  });
});

describe("dashboard reads", () => {
  beforeEach(() => {
    mocks.selectResults = [];
    mocks.listRequiredEventRequirements.mockReset().mockResolvedValue([]);
    mocks.listEventRequirementCompletions.mockReset().mockResolvedValue([]);
    mocks.loadEventShiftCoverage.mockReset().mockResolvedValue([]);
  });

  it("throws NotFoundError for an unknown or foreign event", async () => {
    mocks.selectResults = [[]];
    await expect(getEventDashboardSummary(SCOPE)).rejects.toBeInstanceOf(NotFoundError);
    mocks.selectResults = [[]];
    await expect(listEventDashboardRoster(SCOPE, parseEventRosterFilter({}))).rejects.toBeInstanceOf(NotFoundError);
  });

  it("summarizes a newly created event as zeros and passes the event timezone to coverage", async () => {
    const now = new Date("2036-05-01T00:00:00Z");
    mocks.selectResults = [[EVENT], [], []];

    const summary = await getEventDashboardSummary(SCOPE, now);

    expect(summary.event).toEqual(EVENT);
    expect(summary.registrations.total).toBe(0);
    expect(summary.readiness.noRequiredItems).toBe(true);
    expect(summary.coverage).toMatchObject({ totalShifts: 0, openSeats: 0 });
    expect(mocks.loadEventShiftCoverage).toHaveBeenCalledWith(SCOPE, "America/Los_Angeles", now);
  });

  it("returns the filtered roster with the unfiltered total", async () => {
    mocks.selectResults = [
      [EVENT],
      [
        {
          participationId: "pa",
          profileId: "a",
          name: "A",
          email: null,
          status: "confirmed",
          attendanceResponse: null,
        },
        { participationId: "pb", profileId: "b", name: "B", email: null, status: "declined", attendanceResponse: null },
      ],
      [],
    ];

    const roster = await listEventDashboardRoster(SCOPE, parseEventRosterFilter({ status: "declined" }));

    expect(roster.total).toBe(2);
    expect(roster.entries.map((row) => row.profileId)).toEqual(["b"]);
  });
});
