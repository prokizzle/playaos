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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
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

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberShifts: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";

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
}

describe("signUpForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDefaults();
  });

  it("signs up an eligible active member for a published shift", async () => {
    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(true);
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
    expect(invalidate.memberShifts).toHaveBeenCalled();
  });

  it("rejects a non-active member", async () => {
    mockProfilesFindFirst.mockResolvedValue({ id: "member-1", status: "invited" });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("active members");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an unpublished shift", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2025-08-30", maxSlots: 5, isPublished: false });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a shift outside the caller's org (not found)", async () => {
    mockShiftFindFirst.mockResolvedValue(undefined);

    const result = await signUpForShift("shift-x");

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when already signed up", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1" });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already signed up");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("returns a conflict when a duplicate appears after the pre-check", async () => {
    mockSignupFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: "signup-1" });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already signed up");
  });

  it("rechecks publication under the shift lock", async () => {
    mockExecute.mockResolvedValueOnce([
      { max_slots: 5, is_published: false, shift_date: "2026-08-30", start_time: null, year: 2025 },
    ]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rechecks the shift date under the lock", async () => {
    mockExecute.mockResolvedValueOnce([
      { max_slots: 5, is_published: true, shift_date: "2026-06-30", start_time: null, year: 2025 },
    ]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already started");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rechecks attendance dates under the lock", async () => {
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-08-01", departureDate: "2026-09-05" });
    mockExecute.mockResolvedValueOnce([
      { max_slots: 5, is_published: true, shift_date: "2026-07-31", start_time: null, year: 2025 },
    ]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("attendance dates");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a shift outside the member's attendance dates", async () => {
    mockCampYearsFindFirst.mockResolvedValue({ arrivalDate: "2026-09-01", departureDate: "2026-09-05" });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("attendance dates");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when the shift is full", async () => {
    mockSelectWhere.mockResolvedValue([{ cnt: 5 }]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("full");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("allows signup when maxSlots is null (unlimited capacity)", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-08-30", maxSlots: null, isPublished: true });
    mockExecute.mockResolvedValueOnce([
      { max_slots: null, is_published: true, shift_date: "2026-08-30", start_time: null, year: 2025 },
    ]);
    mockSelectWhere.mockResolvedValue([{ cnt: 100 }]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("rechecks the shift start time under the lock", async () => {
    mockExecute.mockResolvedValueOnce([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "04:00", year: 2025 },
    ]);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already started");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects a shift that has already started", async () => {
    mockShiftFindFirst.mockResolvedValue({ id: "shift-1", shiftDate: "2026-06-01", maxSlots: 5, isPublished: true });

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("already started");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when there is no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);

    const result = await signUpForShift("shift-1");

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("cancelShiftSignup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setDefaults();
  });

  it("cancels the member's own signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "member-1" });

    const result = await cancelShiftSignup("signup-1");

    expect(result.success).toBe(true);
    expect(mockDeleteFn).toHaveBeenCalled();
    // Delete is org-scoped (not just by id) — the .where() guard must run.
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
    expect(invalidate.memberShifts).toHaveBeenCalled();
  });

  it("refuses to cancel another member's signup", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", userId: "other-member" });

    const result = await cancelShiftSignup("signup-1");

    expect(result.success).toBe(false);
    expect(mockDeleteFn).not.toHaveBeenCalled();
  });

  it("returns not found when the signup doesn't exist", async () => {
    mockSignupFindFirst.mockResolvedValue(undefined);

    const result = await cancelShiftSignup("signup-x");

    expect(result.success).toBe(false);
    expect(mockDeleteFn).not.toHaveBeenCalled();
  });
});
