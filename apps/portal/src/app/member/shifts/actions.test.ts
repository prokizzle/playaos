import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockProfilesFindFirst,
  mockCampYearsFindFirst,
  mockShiftFindFirst,
  mockSignupFindFirst,
  mockSelectWhere,
  mockInsertValues,
  mockExecute,
  mockDeleteFn,
  mockDeleteWhere,
  mockGetActiveYear,
  mockSignUpMemberForShift,
  mockCancelShared,
  mockResolveEventContextSelection,
} = vi.hoisted(() => ({
  mockProfilesFindFirst: vi.fn(),
  mockCampYearsFindFirst: vi.fn(),
  mockShiftFindFirst: vi.fn(),
  mockSignupFindFirst: vi.fn(),
  mockSelectWhere: vi.fn().mockResolvedValue([{ cnt: 0 }]),
  mockInsertValues: vi.fn().mockResolvedValue([]),
  mockExecute: vi.fn().mockResolvedValue([]),
  mockDeleteFn: vi.fn(),
  mockDeleteWhere: vi.fn().mockResolvedValue([]),
  mockGetActiveYear: vi.fn().mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" }),
  mockSignUpMemberForShift: vi.fn(),
  mockCancelShared: vi.fn(),
  mockResolveEventContextSelection: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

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
          insert: vi.fn(() => ({ values: (...args: unknown[]) => mockInsertValues(...args) })),
          query: { shiftSignups: { findFirst: (...args: unknown[]) => mockSignupFindFirst(...args) } },
        }),
      select: vi.fn(() => makeSelectChain()),
      insert: vi.fn(() => ({ values: (...args: unknown[]) => mockInsertValues(...args) })),
      delete: (...args: unknown[]) => {
        mockDeleteFn(...args);
        return { where: mockDeleteWhere };
      },
      query: {
        profiles: { findFirst: (...args: unknown[]) => mockProfilesFindFirst(...args) },
        memberCampYears: { findFirst: (...args: unknown[]) => mockCampYearsFindFirst(...args) },
        shifts: { findFirst: (...args: unknown[]) => mockShiftFindFirst(...args) },
        shiftSignups: { findFirst: (...args: unknown[]) => mockSignupFindFirst(...args) },
      },
    },
  };
});

vi.mock("@playa-os/portal-data/shifts/signup", () => ({
  cancelShiftSignup: (...args: unknown[]) => mockCancelShared(...args),
}));

vi.mock("@playa-os/portal-data/shifts/signup-guards", () => ({
  signUpMemberForShift: (...args: unknown[]) => mockSignUpMemberForShift(...args),
}));

vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "member-1",
    userId: "member-1",
    supabaseUserId: "sb-1",
    role: "member",
    email: "m@test.com",
  }),
}));

vi.mock("@playa-os/portal-auth/event-context", () => ({
  resolveEventContextSelection: (...args: unknown[]) => mockResolveEventContextSelection(...args),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberShifts: vi.fn(), eventDashboard: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";

import { cancelShiftSignup, signUpForShift } from "./actions";

// Pin "today" so the shift-date floor is deterministic (LA-tz date = 2026-07-01).
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

function setDefaults() {
  mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "active" });
  mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: null, departureDate: null });
  mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: 5, isPublished: true });
  mockSignupFindFirst.mockResolvedValue(undefined);
  mockSelectWhere.mockResolvedValue([{ cnt: 0 }]);
  mockExecute.mockResolvedValue([
    { max_slots: 5, is_published: true, shift_date: "2026-08-30", start_time: null, year: 2025 },
  ]);
  mockInsertValues.mockResolvedValue([]);
  mockDeleteWhere.mockResolvedValue([]);
  mockCancelShared.mockReset().mockResolvedValue({ ok: true, value: { canceled: true, promotedSignupId: "queued" } });
  mockResolveEventContextSelection.mockResolvedValue({
    id: "event-1",
    orgId: "org-1",
    status: "published",
    timezone: "America/New_York",
  });
}

describe("signUpForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDefaults();
    mockSignUpMemberForShift.mockResolvedValue(undefined);
  });

  // The guard sequence itself (capacity, eligibility, LA-timezone edges, the
  // duplicate-after-pre-check race) is tested at its home in
  // packages/portal-data/src/shifts/signup-guards.test.ts. This action is a thin
  // adapter, so what matters here is that it delegates with the right identities.
  it("delegates to the shared guard with the caller as BOTH target and actor", async () => {
    const result = await signUpForShift("event-1", "shift-1");

    expect(result.success).toBe(true);
    expect(mockSignUpMemberForShift).toHaveBeenCalledWith({
      orgId: "org-1",
      targetProfileId: "member-1",
      actorProfileId: "member-1",
      shiftId: "shift-1",
      eventId: "event-1",
      timeZone: "America/New_York",
    });
    expect(invalidate.memberShifts).toHaveBeenCalled();
    expect(invalidate.eventDashboard).toHaveBeenCalledWith("event-1");
  });

  it("invalidates the dashboard of the resolved event, not the raw argument", async () => {
    mockResolveEventContextSelection.mockResolvedValue({
      id: "event-resolved",
      orgId: "org-1",
      status: "published",
      timezone: "America/New_York",
    });

    await signUpForShift("event-from-url", "shift-1");

    expect(invalidate.eventDashboard).toHaveBeenCalledTimes(1);
    expect(invalidate.eventDashboard).toHaveBeenCalledWith("event-resolved");
  });

  it("surfaces a guard rejection as a failed Result and does not revalidate", async () => {
    mockSignUpMemberForShift.mockRejectedValue(new ConflictError("This shift is full"));

    const result = await signUpForShift("event-1", "shift-1");

    expect(result.success).toBe(false);
    expect(invalidate.memberShifts).not.toHaveBeenCalled();
    expect(invalidate.eventDashboard).not.toHaveBeenCalled();
  });

  it("never takes the org or the member id from its argument", async () => {
    // Identity comes from requireOrgContext; the only input is the shift id.
    await signUpForShift("event-1", "shift-1");

    const call = mockSignUpMemberForShift.mock.calls[0][0];
    expect(call.orgId).toBe("org-1");
    expect(call.targetProfileId).toBe("member-1");
    expect(mockResolveEventContextSelection).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      { eventId: "event-1", source: "url" },
      "mutate_own",
    );
  });
});

describe("cancelShiftSignup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDefaults();
  });

  it("cancels the member's own signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "member-1" });

    const result = await cancelShiftSignup("event-1", "signup-1");

    expect(result.success).toBe(true);
    expect(mockCancelShared).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: "org-1",
      userId: "member-1",
      eventId: "event-1",
      timeZone: "America/New_York",
      signupId: "signup-1",
      allowPastCancellation: true,
      nullCapacity: null,
    });
    expect(mockDeleteFn).not.toHaveBeenCalled();
    expect(invalidate.memberShifts).toHaveBeenCalled();
    expect(invalidate.eventDashboard).toHaveBeenCalledWith("event-1");
  });

  it("still invalidates the event dashboard when the signup was already canceled", async () => {
    mockCancelShared.mockResolvedValue({ ok: true, value: { canceled: false, promotedSignupId: null } });

    const result = await cancelShiftSignup("event-1", "signup-1");

    expect(result.success).toBe(true);
    expect(invalidate.eventDashboard).toHaveBeenCalledWith("event-1");
  });

  it("refuses to cancel another member's signup", async () => {
    mockCancelShared.mockResolvedValue({ ok: false, code: "not_your_signup", error: "Cannot cancel another member" });

    const result = await cancelShiftSignup("event-1", "signup-1");

    expect(result.success).toBe(false);
    expect(mockDeleteFn).not.toHaveBeenCalled();
    expect(invalidate.eventDashboard).not.toHaveBeenCalled();
  });

  it("returns not found when the signup doesn't exist", async () => {
    mockCancelShared.mockResolvedValue({ ok: false, code: "signup_not_found", error: "Signup not found" });

    const result = await cancelShiftSignup("event-1", "signup-x");

    expect(result.success).toBe(false);
    expect(mockDeleteFn).not.toHaveBeenCalled();
  });
});
