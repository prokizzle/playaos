import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockProfilesFindFirst,
  mockCampYearsFindFirst,
  mockEventParticipationFindFirst,
  mockShiftFindFirst,
  mockSignupFindFirst,
  mockSelectWhere,
  mockInsertValues,
  mockExecute,
  mockGetActiveYear,
  mockPromote,
} = vi.hoisted(() => ({
  mockProfilesFindFirst: vi.fn(),
  mockCampYearsFindFirst: vi.fn(),
  mockEventParticipationFindFirst: vi.fn(),
  mockShiftFindFirst: vi.fn(),
  mockSignupFindFirst: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockInsertValues: vi.fn(),
  mockExecute: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockPromote: vi.fn(),
}));

vi.mock("@playa-os/db", async () => ({
  ...(await import("../../../db/src/queries/shift-policy")),
  lockShiftRows: (await import("../../../db/src/queries/shift-queue")).lockShiftRows,
  promoteShiftWaitlist: mockPromote,
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "p.id", orgId: "p.org_id" },
  eventParticipations: {
    orgId: "ep.org_id",
    eventId: "ep.event_id",
    profileId: "ep.profile_id",
    status: "ep.status",
  },
  events: {
    id: "events.id",
    orgId: "events.org_id",
  },
  organizations: {
    id: "organizations.id",
  },
  memberCampYears: { userId: "mcy.user_id", year: "mcy.year", orgId: "mcy.org_id" },
  shifts: {
    id: "s.id",
    orgId: "s.org_id",
    eventId: "s.event_id",
    year: "s.year",
    maxSlots: "s.max_slots",
    isPublished: "s.is_published",
    shiftDate: "s.shift_date",
    startTime: "s.start_time",
  },
  shiftSignups: {
    shiftId: "ss.shift_id",
    userId: "ss.user_id",
    orgId: "ss.org_id",
    eventId: "ss.event_id",
    canceledAt: "ss.canceled_at",
    waitlistedAt: "ss.waitlisted_at",
  },
}));

vi.mock("@playa-os/db/client", () => {
  function makeSelectChain() {
    let pending: Promise<unknown> = Promise.resolve([]);
    const chain: Record<string, unknown> = {};
    chain.from = vi.fn(() => chain);
    chain.where = (...args: unknown[]) => {
      pending = mockSelectWhere(...args);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for the Drizzle select chain
    chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => pending.then(resolve, reject);
    return chain;
  }

  return {
    dbAdmin: {
      transaction: async (callback: (tx: unknown) => unknown) =>
        callback({
          execute: mockExecute,
          select: vi.fn(() => makeSelectChain()),
          insert: vi.fn(() => ({
            values: (...args: unknown[]) => {
              mockInsertValues(...args);
              // The guard RETURNS the new signup id (PLA-983), so the mock must too.
              return { returning: () => Promise.resolve([{ id: "signup-1" }]) };
            },
          })),
          query: {
            eventParticipations: { findFirst: (...args: unknown[]) => mockEventParticipationFindFirst(...args) },
            shiftSignups: { findFirst: (...args: unknown[]) => mockSignupFindFirst(...args) },
          },
        }),
      query: {
        profiles: { findFirst: (...args: unknown[]) => mockProfilesFindFirst(...args) },
        eventParticipations: { findFirst: (...args: unknown[]) => mockEventParticipationFindFirst(...args) },
        events: {
          findFirst: vi.fn().mockResolvedValue({
            preset: "theme_camp",
            featureOverrides: null,
            timezone: "America/New_York",
          }),
        },
        organizations: {
          findFirst: vi.fn().mockResolvedValue({ features: {}, preset: "theme_camp" }),
        },
        memberCampYears: { findFirst: (...args: unknown[]) => mockCampYearsFindFirst(...args) },
        shifts: { findFirst: (...args: unknown[]) => mockShiftFindFirst(...args) },
        shiftSignups: { findFirst: (...args: unknown[]) => mockSignupFindFirst(...args) },
      },
    },
  };
});

vi.mock("../queries/active-year", () => ({ getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args) }));

vi.mock("@playa-os/portal-infra/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
  ValidationError: class ValidationError extends Error {},
}));

import { dbAdmin } from "@playa-os/db/client";

import { isEligibleForShiftDate, signUpMemberForShift } from "./signup-guards";

const SELF = { orgId: "org-1", targetProfileId: "member-1", actorProfileId: "member-1", shiftId: "shift-1" };
const ON_BEHALF = { orgId: "org-1", targetProfileId: "member-2", actorProfileId: "leader-1", shiftId: "shift-1" };

// Pin "today" so the shift-date floor is deterministic (LA date = 2026-07-01).
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
  vi.clearAllMocks();
  mockPromote.mockResolvedValue([]);
  mockGetActiveYear.mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" });
  mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
  mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: null, departureDate: null });
  mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: 5, isPublished: true });
  mockSignupFindFirst.mockResolvedValue(undefined);
  mockSelectWhere.mockResolvedValue([{ cnt: 0 }]);
  mockExecute.mockResolvedValue([
    {
      id: "shift-1",
      event_id: null,
      max_slots: 5,
      is_published: true,
      shift_date: "2026-08-30",
      start_time: null,
      year: 2025,
    },
  ]);
  mockInsertValues.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("isEligibleForShiftDate", () => {
  it("allows any date when the member has no attendance window", () => {
    expect(isEligibleForShiftDate("2026-08-30", null, null)).toBe(true);
  });

  it("is inclusive of both bounds", () => {
    expect(isEligibleForShiftDate("2026-08-25", "2026-08-25", "2026-09-02")).toBe(true);
    expect(isEligibleForShiftDate("2026-09-02", "2026-08-25", "2026-09-02")).toBe(true);
  });

  it("rejects dates outside the window", () => {
    expect(isEligibleForShiftDate("2026-08-24", "2026-08-25", "2026-09-02")).toBe(false);
    expect(isEligibleForShiftDate("2026-09-03", "2026-08-25", "2026-09-02")).toBe(false);
  });
});

describe("signUpMemberForShift — self-signup", () => {
  it("signs up an eligible active member for a published shift", async () => {
    await signUpMemberForShift(SELF);

    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "member-1",
        signedUpByUserId: "member-1",
        status: "signed_up",
        orgId: "org-1",
      }),
    );
  });

  it("allows a shift on the current Los Angeles date before UTC midnight", async () => {
    // 2026-07-01T02:00Z is still 2026-06-30 in LA, so a 2026-06-30 shift is today.
    vi.setSystemTime(new Date("2026-07-01T02:00:00Z"));
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-06-30", maxSlots: 5, isPublished: true });
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-06-30", start_time: null, year: 2025 },
    ]);

    await signUpMemberForShift(SELF);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("rejects a same-day shift whose start time has already passed", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-07-01", maxSlots: 5, isPublished: true });
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "00:30:00", year: 2025 },
    ]);

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/already started/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when already signed up", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1" });

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/Already signed up/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns a conflict when a duplicate appears after the pre-check", async () => {
    // Pre-check clean, then a concurrent request wins the race before the lock.
    mockSignupFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: "signup-1" });

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/Already signed up/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when the shift is full", async () => {
    mockSelectWhere.mockResolvedValue([{ cnt: 5 }]);

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/full/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an inactive member", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "approved" });

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/active members/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an unpublished shift", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: 5, isPublished: false });

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/Shift/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a shift outside the member's attendance window", async () => {
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-09-01", departureDate: "2026-09-05" });

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/attendance dates/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when there is no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    await expect(signUpMemberForShift(SELF)).rejects.toThrow(/No active camp year/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("signUpMemberForShift — canonical event signup", () => {
  const eventId = "event-1";

  beforeEach(() => {
    mockEventParticipationFindFirst.mockResolvedValue({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      attendanceResponse: "attending",
      status: "confirmed",
    });
    mockShiftFindFirst.mockResolvedValue({
      id: "shift-1",
      shiftDate: "2026-08-30",
      maxSlots: 5,
      isPublished: true,
    });
    mockExecute.mockResolvedValue([
      {
        id: "shift-1",
        event_id: eventId,
        max_slots: 5,
        is_published: true,
        shift_date: "2026-08-30",
        start_time: null,
        year: 2025,
      },
    ]);
  });

  it("uses event participation dates and writes the canonical event id without an active-year lookup", async () => {
    await signUpMemberForShift({ ...SELF, eventId });

    expect(mockGetActiveYear).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId }));
  });

  it("rejects a participation marked not attending", async () => {
    mockEventParticipationFindFirst.mockResolvedValue({
      arrivalDate: null,
      departureDate: null,
      attendanceResponse: "not_attending",
      status: "confirmed",
    });

    await expect(signUpMemberForShift({ ...SELF, eventId })).rejects.toThrow(/participation is required/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when no participation exists for the selected event", async () => {
    mockEventParticipationFindFirst.mockResolvedValue(undefined);

    await expect(signUpMemberForShift({ ...SELF, eventId })).rejects.toThrow(/participation is required/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a participation that has not been confirmed", async () => {
    mockEventParticipationFindFirst.mockResolvedValue({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      attendanceResponse: "attending",
      status: "pending",
    });

    await expect(signUpMemberForShift({ ...SELF, eventId })).rejects.toThrow(/participation is required/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("keeps rejecting a legacy_unknown participation an organizer has not decided (playa-0i3qp.17)", async () => {
    mockEventParticipationFindFirst.mockResolvedValue({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      attendanceResponse: "attending",
      status: "legacy_unknown",
    });

    await expect(signUpMemberForShift({ ...SELF, eventId })).rejects.toThrow(/participation is required/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("signs up a former legacy_unknown participant once an organizer confirmed them (playa-0i3qp.17)", async () => {
    // decideEventParticipation moves legacy_unknown to confirmed and keeps attendance as recorded.
    mockEventParticipationFindFirst.mockResolvedValue({
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      attendanceResponse: "attending",
      status: "confirmed",
    });

    await signUpMemberForShift({ ...SELF, eventId });

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId }));
  });

  it("rejects when the event override disables shift scheduling", async () => {
    vi.mocked(dbAdmin.query.events.findFirst).mockResolvedValueOnce({
      preset: "theme_camp",
      featureOverrides: { ShiftScheduling: false },
      timezone: "America/New_York",
    } as never);

    await expect(signUpMemberForShift({ ...SELF, eventId })).rejects.toThrow(/Shift scheduling is disabled/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("signUpMemberForShift — on-behalf (PLA-972 seam)", () => {
  it("records the TARGET as owner and the ACTOR as who signed them up", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-2", status: "active" });

    await signUpMemberForShift(ON_BEHALF);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "member-2", signedUpByUserId: "leader-1" }),
    );
  });

  it("checks the TARGET's active status, not the actor's", async () => {
    // The actor may well be active; what matters is that the target is not.
    mockProfilesFindFirst.mockResolvedValue({ id: "member-2", status: "approved" });

    await expect(signUpMemberForShift(ON_BEHALF)).rejects.toThrow(/active members/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("checks the TARGET's attendance window, not the actor's", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-2", status: "active" });
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-09-01", departureDate: "2026-09-05" });

    await expect(signUpMemberForShift(ON_BEHALF)).rejects.toThrow(/attendance dates/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("does NOT let an actor bypass capacity", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-2", status: "active" });
    mockSelectWhere.mockResolvedValue([{ cnt: 5 }]);

    await expect(signUpMemberForShift(ON_BEHALF)).rejects.toThrow(/full/);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("looks up the TARGET's profile and camp year, never the actor's", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-2", status: "active" });

    await signUpMemberForShift(ON_BEHALF);

    // Both reads are keyed on the target; the actor is only ever written as the attributor.
    expect(JSON.stringify(mockProfilesFindFirst.mock.calls)).toContain("member-2");
    expect(JSON.stringify(mockProfilesFindFirst.mock.calls)).not.toContain("leader-1");
    expect(JSON.stringify(mockCampYearsFindFirst.mock.calls)).not.toContain("leader-1");
  });
});

it("reconciles stranded queue capacity before a private direct admission", async () => {
  mockPromote.mockImplementation(async () => {
    mockSelectWhere.mockResolvedValue([{ cnt: 5 }]);
    return ["older-queued"];
  });
  await expect(signUpMemberForShift(SELF)).rejects.toThrow("full");
  expect(mockPromote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", {
    nullCapacity: null,
    timeZone: "America/Los_Angeles",
  });
  expect(mockInsertValues).not.toHaveBeenCalled();
});
it("does not let a private unlimited-capacity admission skip an outstanding queue", async () => {
  mockExecute.mockResolvedValue([
    { id: "shift-1", max_slots: null, is_published: true, shift_date: "2026-08-30", start_time: null, year: 2025 },
  ]);
  mockSignupFindFirst
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ id: "queued" });
  await expect(signUpMemberForShift(SELF)).rejects.toThrow("waitlist");
  expect(mockInsertValues).not.toHaveBeenCalled();
});

it("drains a null-unlimited queue before admitting a private member beyond six occupants", async () => {
  mockExecute.mockResolvedValue([
    { id: "shift-1", max_slots: null, is_published: true, shift_date: "2026-08-30", start_time: null, year: 2025 },
  ]);
  mockSelectWhere.mockResolvedValue([{ cnt: 12 }]);
  mockPromote.mockResolvedValue(["older-queued"]);
  await expect(signUpMemberForShift(SELF)).resolves.toEqual({ id: "signup-1" });
  expect(mockPromote).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", {
    nullCapacity: null,
    timeZone: "America/Los_Angeles",
  });
  expect(mockInsertValues).toHaveBeenCalled();
});
