import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockShiftFindFirst, mockSignupFindFirst, mockExecute, mockSelectWhere, mockInsert, mockInsertValues } =
  vi.hoisted(() => ({
    mockShiftFindFirst: vi.fn(),
    mockSignupFindFirst: vi.fn(),
    mockExecute: vi.fn(),
    mockSelectWhere: vi.fn(),
    mockInsert: vi.fn(),
    mockInsertValues: vi.fn(),
  }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

function createDb() {
  function makeSelectChain() {
    let pending: Promise<unknown> = Promise.resolve([]);
    const chain: Record<string, unknown> = {};
    chain.from = vi.fn(() => chain);
    chain.where = (...args: unknown[]) => {
      pending = mockSelectWhere(...args);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for the Drizzle select chain
    chain.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
      pending.then(resolve, reject);
    return chain;
  }

  return {
    query: {
      shifts: { findFirst: mockShiftFindFirst },
      shiftSignups: { findFirst: mockSignupFindFirst },
    },
    transaction: async <T>(callback: (tx: unknown) => Promise<T>) =>
      callback({
        execute: mockExecute,
        select: vi.fn(() => makeSelectChain()),
        insert: mockInsert,
      }),
  };
}

import { signUpForShift } from "./signup";

describe("signUpForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T15:00:00Z"));
    mockShiftFindFirst.mockResolvedValue({
      id: "shift-1",
      isPublished: true,
      startTime: null,
      shiftDate: "2026-08-30",
      maxSlots: 5,
    });
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", waitlistedAt: null });
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: true, shift_date: "2026-08-30", start_time: null }]);
    mockSelectWhere.mockResolvedValue([{ count: 0 }]);
    mockInsertValues.mockReturnValue({ onConflictDoNothing: vi.fn().mockResolvedValue([]) });
    mockInsert.mockReturnValue({ values: mockInsertValues });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves a locked shift-not-found result", async () => {
    mockExecute.mockResolvedValue([]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "shift_not_found", error: "Shift not found" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });

  it("preserves a locked unpublished result", async () => {
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: false, shift_date: "2026-08-30", start_time: null }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "not_published", error: "Shift is not published" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a shift that starts while waiting for the row lock", async () => {
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "08:00" },
    ]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_started", error: "Shift has already started" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("interprets locked start times in Los Angeles time", async () => {
    vi.setSystemTime(new Date("2026-07-01T14:59:00Z"));
    mockExecute.mockResolvedValue([
      { max_slots: 5, is_published: true, shift_date: "2026-07-01", start_time: "08:00" },
    ]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
  });

  it("rejects a locked past-date shift without a start time", async () => {
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: true, shift_date: "2026-06-30", start_time: null }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_started", error: "Shift has already started" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("signs up when capacity is available", async () => {
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", waitlistedAt: null });

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signupId).toEqual(expect.any(String));
      expect(result.value.waitlisted).toBe(false);
    }
    expect(mockInsertValues).toHaveBeenCalled();
    expect(mockInsertValues.mock.calls[0]?.[0]).not.toHaveProperty("waitlistedAt");
  });

  it("waitlists a signup when capacity is reached", async () => {
    mockSelectWhere.mockResolvedValue([{ count: 5 }]);
    mockSignupFindFirst.mockResolvedValue({ id: "signup-1", waitlistedAt: "2026-07-01T12:00:00.000Z" });

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.signupId).toEqual(expect.any(String));
      expect(result.value.waitlisted).toBe(true);
    }
    expect(mockInsertValues).toHaveBeenCalled();
    expect(mockInsertValues.mock.calls[0]?.[0]).toHaveProperty("waitlistedAt", expect.any(String));
  });

  it("returns already signed up when the insert conflicts", async () => {
    mockSignupFindFirst.mockResolvedValue(undefined);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "already_signed_up", error: "Already signed up for this shift" });
  });
});
