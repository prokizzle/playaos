import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockShiftFindFirst, mockSignupFindFirst, mockExecute, mockInsert } = vi.hoisted(() => ({
  mockShiftFindFirst: vi.fn(),
  mockSignupFindFirst: vi.fn(),
  mockExecute: vi.fn(),
  mockInsert: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

function createDb() {
  return {
    query: {
      shifts: { findFirst: mockShiftFindFirst },
      shiftSignups: { findFirst: mockSignupFindFirst },
    },
    transaction: async <T>(callback: (tx: unknown) => Promise<T>) =>
      callback({
        execute: mockExecute,
        select: vi.fn(),
        insert: mockInsert,
      }),
  };
}

import { signUpForShift } from "./signup";

describe("signUpForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShiftFindFirst.mockResolvedValue({
      id: "shift-1",
      isPublished: true,
      startTime: null,
      shiftDate: "2026-08-30",
      maxSlots: 5,
    });
    mockSignupFindFirst.mockResolvedValue(undefined);
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoNothing: vi.fn().mockResolvedValue([]),
      }),
    });
  });

  it("preserves a locked shift-not-found result", async () => {
    mockExecute.mockResolvedValue([]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "shift_not_found", error: "Shift not found" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });

  it("preserves a locked unpublished result", async () => {
    mockExecute.mockResolvedValue([{ max_slots: 5, is_published: false }]);

    const result = await signUpForShift({ db: createDb(), orgId: "org-1", shiftId: "shift-1", userId: "user-1" });

    expect(result).toEqual({ ok: false, code: "not_published", error: "Shift is not published" });
    expect(mockSignupFindFirst).not.toHaveBeenCalled();
  });
});
