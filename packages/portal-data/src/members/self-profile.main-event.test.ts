import { campParticipationDetails, eventParticipations, legacyCampYearDetails } from "@playa-os/db/schema";
import { memberCampYears } from "@playa-os/db/schema/camp-years";
import { profiles } from "@playa-os/db/schema/profiles";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real participation writer and history helper against an in-memory event row: a travel
// edit reaches the main event, an attendance-history edit never does (ADR-132, playa-0i3qp.11.5.4).
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), upsert: vi.fn(), notify: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
// The org KEY SHARE is pinned by participation/org-and-event-lock-order.integration.test.ts.
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: vi.fn().mockResolvedValue(undefined) }));
// The participation writer's annual upsert is recorded; setAttendedYears runs for real against the
// chain-mocked tx below, so its annual writes land in `annualWrites`.
vi.mock("../queries/camp-years", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../queries/camp-years")>()),
  upsertCampYear: mocks.upsert,
}));
const releaseSeats = vi.hoisted(() => vi.fn());
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));

import { updateMemberSelfProfile } from "./self-profile";

const ORG = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PARTICIPATION = "33333333-3333-4333-8333-333333333333";
const OLDER = "2027-01-01T00:00:00.000Z";
const NEWER = "2027-06-01T00:00:00.000Z";

interface EventState {
  participation: Record<string, unknown>;
  details: Record<string, unknown> | undefined;
  annual: Record<string, unknown>[];
  /** Every member_camp_years write: an update's set, or an insert's values. */
  annualWrites: Record<string, unknown>[];
}
let state: EventState;

function rowsFor(table: unknown): unknown[] {
  if (table === profiles) return [{ id: MEMBER }];
  if (table === memberCampYears) return state.annual;
  if (table === legacyCampYearDetails) return [{ eventId: EVENT }];
  if (table === eventParticipations) return [state.participation];
  if (table === campParticipationDetails) return state.details ? [state.details] : [];
  return [];
}

/**
 * A select chain that can be awaited directly or ended with `.limit()`, like Drizzle's builder.
 * A projection keeps only the selected keys, so a narrow read cannot pass for a full row.
 */
function selectChain(fields?: Record<string, unknown>) {
  let table: unknown;
  const project = (rows: unknown[]) =>
    fields
      ? rows.map((row) =>
          Object.fromEntries(Object.keys(fields).map((key) => [key, (row as Record<string, unknown>)[key]])),
        )
      : rows;
  const chain = {
    from: (from: unknown) => {
      table = from;
      return chain;
    },
    where: () => chain,
    for: () => chain,
    limit: async () => project(rowsFor(table)),
    // biome-ignore lint/suspicious/noThenProperty: mimics Drizzle's awaitable query builder
    then: (resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) =>
      Promise.resolve(project(rowsFor(table))).then(resolve, reject),
  };
  return chain;
}

const tx = {
  // lockMemberYear's pg_advisory_xact_lock.
  execute: async () => [],
  select: (fields?: Record<string, unknown>) => selectChain(fields),
  update: (table: unknown) => ({
    set: (set: Record<string, unknown>) => ({
      where: async () => {
        if (table === eventParticipations) state.participation = { ...state.participation, ...set };
        if (table === memberCampYears) state.annualWrites.push(set);
      },
    }),
  }),
  insert: (table: unknown) => ({
    values: (values: Record<string, unknown>) => ({
      onConflictDoUpdate: async ({ set }: { set: Record<string, unknown> }) => {
        if (table === memberCampYears) state.annualWrites.push(values);
        else state.details = state.details ? { ...state.details, ...set } : values;
      },
    }),
  }),
  query: {
    profiles: { findFirst: async () => ({ id: MEMBER, firstName: "Ada", lastName: "Lovelace" }) },
    campYears: { findFirst: async () => ({ year: 2027 }) },
    memberCampYears: { findFirst: async () => state.annual[0] },
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  state = {
    participation: {
      id: PARTICIPATION,
      attendanceResponse: "attending",
      arrivalDate: null,
      departureDate: null,
      fieldsUpdatedAt: NEWER,
    },
    details: { wantsBikeRental: true, bikeTypePreference: "ebike", updatedAt: NEWER },
    annual: [
      {
        year: 2027,
        attendanceResponse: "attending",
        arrivalDate: null,
        departureDate: null,
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        updatedAt: OLDER,
      },
    ],
    annualWrites: [],
  };
});

describe("self-profile edit after an earlier main-event answer (playa-0i3qp.25)", () => {
  it("replaces the event's older attendance and bike answer with the member's newer one", async () => {
    const result = await updateMemberSelfProfile(
      ORG,
      MEMBER,
      {
        campYear: { attendanceResponse: "not_attending", wantsBikeRental: false, bikeTypePreference: null },
      },
      2027,
    );
    expect(result.ok).toBe(true);
    expect(state.participation.attendanceResponse).toBe("not_attending");
    expect(state.details).toMatchObject({ wantsBikeRental: false, bikeTypePreference: null });
  });

  // ADR-132 / playa-0i3qp.11.5.4: attendance history is annual-only. Toggling a past year writes
  // member_camp_years and never that year's main event participation.
  it("leaves the main event untouched when a past year is removed from attendance history", async () => {
    state.annual = [{ ...state.annual[0], year: 2025 }];
    const before = { ...state.participation };
    const result = await updateMemberSelfProfile(ORG, MEMBER, { yearsAttended: [] }, 2027);
    expect(result.ok).toBe(true);
    expect(state.participation).toEqual(before);
    expect(state.details).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "ebike", updatedAt: NEWER });
    expect(state.annualWrites).toEqual([{ attendanceResponse: "not_attending", updatedAt: expect.any(String) }]);
    expect(releaseSeats).not.toHaveBeenCalled();
  });

  it("leaves the main event untouched when a past year is added to attendance history", async () => {
    state.participation = { ...state.participation, attendanceResponse: "not_attending" };
    state.annual = [];
    const before = { ...state.participation };
    const result = await updateMemberSelfProfile(ORG, MEMBER, { yearsAttended: [2025] }, 2027);
    expect(result.ok).toBe(true);
    expect(state.participation).toEqual(before);
    expect(state.annualWrites).toEqual([
      expect.objectContaining({ userId: MEMBER, year: 2025, orgId: ORG, attendanceResponse: "attending" }),
    ]);
  });

  it("does not rewrite an unticked year the member never marked as attended", async () => {
    state.annual = [{ ...state.annual[0], year: 2025, attendanceResponse: "undecided" }];
    const result = await updateMemberSelfProfile(ORG, MEMBER, { yearsAttended: [] }, 2027);
    expect(result.ok).toBe(true);
    expect(state.participation).toMatchObject({ attendanceResponse: "attending", fieldsUpdatedAt: NEWER });
    expect(state.annualWrites).toEqual([]);
  });

  // Copilot #4489974013: the final reconcile keeps every submitted annual field, not only the
  // event subset, so an older event transport answer never overwrites the one just saved.
  it("stores the submitted transport mode with a mixed travel edit", async () => {
    state.details = { ...state.details, transportMode: "car" } as EventState["details"];
    const result = await updateMemberSelfProfile(
      ORG,
      MEMBER,
      {
        campYear: { arrivalDate: "2027-08-22", transportMode: "burner_bus" },
      },
      2027,
    );
    expect(result.ok).toBe(true);
    expect(state.participation.arrivalDate).toBe("2027-08-22");
    const stored = mocks.upsert.mock.calls.at(-1)?.[3];
    expect(stored).toMatchObject({ arrivalDate: "2027-08-22", transportMode: "burner_bus" });
  });

  it("does not rewrite an unchanged attended year", async () => {
    state.participation = { ...state.participation, attendanceResponse: "not_attending" };
    state.annual = [{ ...state.annual[0], year: 2025 }];
    const result = await updateMemberSelfProfile(ORG, MEMBER, { yearsAttended: [2025] }, 2027);
    expect(result.ok).toBe(true);
    expect(state.participation).toMatchObject({ attendanceResponse: "not_attending", fieldsUpdatedAt: NEWER });
    expect(state.annualWrites).toEqual([]);
  });
});
