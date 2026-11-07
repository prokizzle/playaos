import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Later-edit regression for playa-0i3qp.25: event reads no longer fall back to member_camp_years,
 * so a leader's annual edit must reach the main event's participation. Runs the REAL
 * syncMainEventParticipation against a fake transaction.
 */
const { calls, tx } = vi.hoisted(() => {
  const calls = {
    selectResults: [] as unknown[][],
    updates: [] as Record<string, unknown>[],
    inserts: [] as Record<string, unknown>[],
    beforeRow: undefined as Record<string, unknown> | undefined,
  };
  const tx = {
    // lockMemberYear's pg_advisory_xact_lock.
    execute: async () => [],
    select: () => {
      const chain = {
        from: () => chain,
        where: () => chain,
        for: () => chain,
        limit: async () => calls.selectResults.shift() ?? [],
      };
      return chain;
    },
    update: () => ({
      set: (set: Record<string, unknown>) => ({
        where: async () => {
          calls.updates.push(set);
        },
      }),
    }),
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoUpdate: async () => {
          calls.inserts.push(values);
        },
      }),
    }),
  };
  return { calls, tx };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (callback: (t: typeof tx) => Promise<unknown>) => callback(tx),
    insert: () => ({ values: () => Promise.resolve(undefined) }),
  },
}));
vi.mock("./member-groups", () => ({ assertLeadsGroupContaining: vi.fn().mockResolvedValue("group-1") }));
vi.mock("./active-year", () => ({ getActiveYear: vi.fn().mockResolvedValue({ year: 2026 }) }));
vi.mock("./camp-years", () => ({ upsertCampYear: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: vi.fn() }));

import { updateGroupMemberProfile } from "./member-groups-edit";

const BASE = { leaderProfileId: "leader-1", targetProfileId: "member-1", orgId: "org-1" };
const MAIN_EVENT = [{ eventId: "event-1" }];
const participation = (over: Record<string, unknown> = {}) => [
  {
    id: "participation-1",
    attendanceResponse: "attending",
    arrivalDate: "2026-08-20",
    departureDate: "2026-09-01",
    updatedAt: "2026-05-01T00:00:00.000Z",
    ...over,
  },
];

// The pre-edit annual row is the first select (locked FOR UPDATE), ahead of the sync's reads.
const preEdit = () => (calls.beforeRow ? [calls.beforeRow] : []);

beforeEach(() => {
  calls.selectResults = [];
  calls.updates = [];
  calls.inserts = [];
  calls.beforeRow = {
    attendanceResponse: "attending",
    arrivalDate: "2026-08-20",
    departureDate: "2026-09-01",
    wantsBikeRental: null,
    bikeTypePreference: null,
    updatedAt: "2026-04-01T00:00:00.000Z",
  };
});

describe("updateGroupMemberProfile — later edit reaches the main event", () => {
  it("replaces the participation's older arrival date with the leader's newer one", async () => {
    calls.selectResults = [preEdit(), MAIN_EVENT, participation()];

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(calls.updates).toEqual([{ arrivalDate: "2026-08-25" }]);
    expect(calls.inserts).toEqual([]);
  });

  it("writes both newer dates when the leader changes the pair", async () => {
    calls.selectResults = [preEdit(), MAIN_EVENT, participation()];

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-24", departureDate: "2026-09-03" } });

    expect(calls.updates).toEqual([{ arrivalDate: "2026-08-24", departureDate: "2026-09-03" }]);
  });

  it("never creates a participation when the member has none for the main event", async () => {
    calls.selectResults = [preEdit(), MAIN_EVENT, []];

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(calls.updates).toEqual([]);
    expect(calls.inserts).toEqual([]);
  });

  it("writes nothing when the year maps to more than one main event", async () => {
    calls.selectResults = [preEdit(), [{ eventId: "event-1" }, { eventId: "event-2" }], participation()];

    await updateGroupMemberProfile({ ...BASE, fields: { arrivalDate: "2026-08-25" } });

    expect(calls.updates).toEqual([]);
  });
});
