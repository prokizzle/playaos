import { beforeEach, describe, expect, it, vi } from "vitest";

// Harness first so vi.mock factories register before mocked module imports.
import { mocks, resetMockDefaults } from "./shift-actions.test-harness";
import { clearShiftsForDate, copyShiftDay, notifyAssignedMembers } from "./shift-batch-actions";

describe("clearShiftsForDate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
  });

  it("clears all shifts for a date", async () => {
    // First select returns shifts for the date
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "shift-2" }, { id: "shift-1" }]);
    mocks.lockShifts.mockResolvedValueOnce([
      { id: "shift-1", shift_date: "2025-08-28", year: 2025 },
      { id: "shift-2", shift_date: "2025-08-28", year: 2025 },
    ]);

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(2);
    expect(mocks.lockShifts).toHaveBeenCalledWith(expect.anything(), "org-1", ["shift-2", "shift-1"]);
    expect(mocks.lockShifts.mock.invocationCallOrder[0]).toBeLessThan(mocks.mockDeleteFn.mock.invocationCallOrder[0]);
  });

  it("does not delete a shift that moved to another date before the parent lock", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "shift-1" }]);
    mocks.lockShifts.mockResolvedValueOnce([{ id: "shift-1", shift_date: "2025-08-29", year: 2025 }]);
    const result = await clearShiftsForDate("2025-08-28");
    expect(result).toMatchObject({ success: true, data: { deletedCount: 0 } });
    expect(mocks.mockDeleteFn).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("returns zero count when no shifts on date", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(0);
  });
});

const operationMocks = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@playa-os/portal-data/shifts/admin-operations", async (importOriginal) => {
  const original = await importOriginal<typeof import("@playa-os/portal-data/shifts/admin-operations")>();
  return { ...original, runShiftAdminOperation: operationMocks.run };
});

describe("copyShiftDay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    operationMocks.run.mockReset().mockResolvedValue({ copiedCount: 1, skippedCount: 2 });
  });

  it("delegates to the canonical copy operation with the authenticated org and preserves skipped counts", async () => {
    const result = await copyShiftDay("2025-12-31", "2026-01-01");
    expect(operationMocks.run).toHaveBeenCalledWith("org-1", {
      action: "copy_day",
      sourceDate: "2025-12-31",
      targetDate: "2026-01-01",
      publish: true,
    });
    expect(result).toEqual({ success: true, data: { copiedCount: 1, skippedCount: 2 } });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).toHaveBeenCalledOnce();
  });

  it("preserves zero copies when all source shifts already exist", async () => {
    operationMocks.run.mockResolvedValue({ copiedCount: 0, skippedCount: 3 });
    await expect(copyShiftDay("2025-08-28", "2025-08-29")).resolves.toEqual({
      success: true,
      data: { copiedCount: 0, skippedCount: 3 },
    });
  });

  it("surfaces a missing source day's validation error without invalidating", async () => {
    const { ShiftAdminOperationError } = await import("@playa-os/portal-data/shifts/admin-operations");
    operationMocks.run.mockRejectedValue(new ShiftAdminOperationError("validation", "No shifts found on source date"));
    const result = await copyShiftDay("2025-08-28", "2025-08-29");
    expect(result).toMatchObject({ success: false, error: "No shifts found on source date" });
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });
});

describe("notifyAssignedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("publishes assignments and sends push notifications", async () => {
    // rows query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service Shift",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: "volunteer",
        profileName: "Alice",
        profileEmail: "alice@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          totalMembers: 1,
        }),
      );
    }
    // Does not publish (shifts are visible on creation) — only sends the push notification
    expect(mocks.mockUpdateSet).not.toHaveBeenCalledWith(expect.objectContaining({ isPublished: expect.anything() }));
    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["u-1"],
        title: "Your shift assignments",
      }),
    );
  });

  it("throws when no assignments found", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No confirmed shift assignments to notify");
    }
  });

  it("skips non-confirmed signups", async () => {
    // SQL now filters by shiftSignups.status = 'confirmed', so cancelled/pending
    // signups are excluded at the DB level — the query returns no rows
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No confirmed shift assignments to notify");
    }
  });

  it("sends push to members without email (push uses userId, not email)", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service Shift",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: "Alice",
        profileEmail: null,
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    expect(mocks.sendPush).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u-1"] }));
  });

  it("groups multiple shifts under same member", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service Shift",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: "volunteer",
        profileName: "Alice",
        profileEmail: "alice@test.com",
      },
      {
        shiftId: "shift-2",
        shiftDate: "2025-08-26",
        startTime: "17:00",
        endTime: "20:00",
        shiftTypeName: "Dinner Prep",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: "Alice",
        profileEmail: "alice@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    if (result.success) {
      // Only 1 member even with 2 shifts
      expect(result.data?.totalMembers).toBe(1);
    }
    // Only 1 push notification (per member, not per shift)
    expect(mocks.sendPush).toHaveBeenCalledTimes(1);
  });

  it("handles null startTime and endTime with defaults", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: null,
        endTime: null,
        shiftTypeName: null,
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: null,
        profileEmail: "alice@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
  });
});

describe("clearShiftsForDate – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
  });

  it("counts only successful deletions", async () => {
    // Return 3 shifts for the date
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "shift-1" }, { id: "shift-2" }, { id: "shift-3" }]);
    mocks.lockShifts.mockResolvedValueOnce([
      { id: "shift-1", shift_date: "2025-08-28", year: 2025 },
      { id: "shift-2", shift_date: "2025-08-28", year: 2025 },
      { id: "shift-3", shift_date: "2025-08-28", year: 2025 },
    ]);

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deletedCount).toBe(3);
    }
  });
});

describe("notifyAssignedMembers – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("handles null shiftTypeName, profileName, startTime, endTime, and signupRole", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: null,
        endTime: null,
        shiftTypeName: null,
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: null,
        profileEmail: "alice@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.totalMembers).toBe(1);
    }
  });

  it("handles multiple members with push notifications", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: "lead",
        profileName: "Alice",
        profileEmail: "alice@test.com",
      },
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service",
        signupUserId: "u-2",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: "Bob",
        profileEmail: "bob@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.totalMembers).toBe(2);
    }
    // Push notifications are batched into a single call with all user IDs
    expect(mocks.sendPush).toHaveBeenCalledTimes(1);
    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: expect.arrayContaining(["u-1", "u-2"]),
      }),
    );
  });

  it("includes members with null email alongside those with email", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service",
        signupUserId: "u-1",
        signupStatus: "confirmed",
        signupRole: null,
        profileName: "Alice",
        profileEmail: null,
      },
      {
        shiftId: "shift-1",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        shiftTypeName: "Service",
        signupUserId: "u-2",
        signupStatus: "confirmed",
        signupRole: "volunteer",
        profileName: "Bob",
        profileEmail: "bob@test.com",
      },
    ]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.totalMembers).toBe(2);
    }
    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: expect.arrayContaining(["u-1", "u-2"]),
      }),
    );
  });
});
