import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Runs the real syncMainEventParticipation against a chain-mocked tx to prove a member's later
 * onboarding answer overwrites an older answer already on the year's main event (playa-0i3qp.25).
 */
const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  upsert: vi.fn(),
  selectResults: [] as unknown[][],
  updates: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
const releaseSeats = vi.hoisted(() => vi.fn());
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: releaseSeats }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
// The org KEY SHARE is pinned by participation/org-and-event-lock-order.integration.test.ts.
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: vi.fn().mockResolvedValue(undefined) }));

import { updateMemberOnboarding } from "./onboarding-update";

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PARTICIPATION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OLD = "2030-01-01T00:00:00.000Z";
const NEW = "2030-09-01T00:00:00.000Z";

const selectChain = () => {
  const chain = {
    from: () => chain,
    where: () => chain,
    for: () => chain,
    limit: async () => mocks.selectResults.shift() ?? [],
  };
  return chain;
};

const tx = {
  // lockMemberYear's pg_advisory_xact_lock.
  execute: async () => [],
  query: {
    profiles: { findFirst: vi.fn() },
    campYears: { findFirst: vi.fn() },
  },
  update: () => ({
    set: (set: Record<string, unknown>) => ({
      where: async () => {
        mocks.updates.push(set);
      },
    }),
  }),
  insert: () => ({
    values: (values: Record<string, unknown>) => ({
      onConflictDoUpdate: async () => {
        mocks.inserts.push(values);
      },
    }),
  }),
  select: selectChain,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.selectResults = [];
  mocks.updates = [];
  mocks.inserts = [];
  mocks.transaction.mockImplementation((callback) => callback(tx));
  tx.query.profiles.findFirst.mockResolvedValue({ id: PROFILE });
  tx.query.campYears.findFirst.mockResolvedValue({ year: 2030 });
});

describe("onboarding attendance reaches the main event", () => {
  it("replaces an older main-event answer with the member's newer onboarding answer", async () => {
    // Selects in order: the locked pre-edit annual row, the main event, the participation.
    mocks.selectResults.push(
      [
        {
          attendanceResponse: "undecided",
          arrivalDate: null,
          departureDate: null,
          wantsBikeRental: null,
          bikeTypePreference: null,
          updatedAt: OLD,
        },
      ],
      [{ eventId: EVENT }],
      [{ status: "published" }],
      [
        {
          id: PARTICIPATION,
          attendanceResponse: "undecided",
          arrivalDate: null,
          departureDate: null,
          fieldsUpdatedAt: NEW,
        },
      ],
    );

    const result = await updateMemberOnboarding({
      orgId: ORG,
      profileId: PROFILE,
      payload: { year: 2030, attendanceResponse: "attending", transportMode: "burner_air" },
    });

    expect(result).toEqual({ ok: true, value: { profileId: PROFILE, year: 2030 } });
    expect(mocks.updates).toEqual([{ attendanceResponse: "attending" }]);
    expect(mocks.inserts).toEqual([]);
  });

  // Copilot #4489974013: the final reconcile keeps the whole submitted annual patch, so the event's
  // older transport answer never overwrites the transport mode the member just chose.
  it("stores the submitted transport mode after reconciling a mixed onboarding edit", async () => {
    // Selects: pre-edit annual row, main event, participation, then the event's details row.
    mocks.selectResults.push(
      [{ attendanceResponse: "undecided", updatedAt: OLD }],
      [{ eventId: EVENT }],
      [{ status: "published" }],
      [
        {
          id: PARTICIPATION,
          attendanceResponse: "undecided",
          arrivalDate: null,
          departureDate: null,
          fieldsUpdatedAt: NEW,
        },
      ],
      [{ transportMode: "car", updatedAt: NEW }],
    );

    await updateMemberOnboarding({
      orgId: ORG,
      profileId: PROFILE,
      payload: { year: 2030, attendanceResponse: "attending", transportMode: "burner_air" },
    });

    const stored = mocks.upsert.mock.calls.at(-1)?.[3];
    expect(stored).toMatchObject({ attendanceResponse: "attending", transportMode: "burner_air" });
  });

  it("never creates a participation when the member has none on the main event", async () => {
    mocks.selectResults.push([], [{ eventId: EVENT }], [{ status: "published" }], []);

    await updateMemberOnboarding({ orgId: ORG, profileId: PROFILE, payload: { attendanceResponse: "attending" } });

    expect(mocks.upsert).toHaveBeenCalled();
    expect(mocks.updates).toEqual([]);
    expect(mocks.inserts).toEqual([]);
  });
});
