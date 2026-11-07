import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Harness first so vi.mock factories register before mocked module imports.
import { mocks, resetMockDefaults, TOKEN } from "./shift-actions.test-harness";
import { clearShiftsForDate, copyShiftDay, notifyAssignedMembers } from "./shift-batch-actions";

const operationMocks = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@playa-os/portal-data/shifts/admin-operations", async (importOriginal) => {
  const original = await importOriginal<typeof import("@playa-os/portal-data/shifts/admin-operations")>();
  return { ...original, runShiftAdminOperation: operationMocks.run };
});

const EVENT_A = { orgId: "org-1", profileId: "admin-user", scope: { year: 2025, eventId: "event-a" } };

describe("clearShiftsForDate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    operationMocks.run.mockReset().mockResolvedValue({ deletedCount: 2 });
  });

  it("clears only the rendered scope's shifts through the canonical scoped operation", async () => {
    mocks.requireShiftScope.mockResolvedValue(EVENT_A);

    const result = await clearShiftsForDate("event-a", "2025-08-28");

    expect(mocks.requireShiftScope).toHaveBeenCalledWith("event-a");
    expect(operationMocks.run).toHaveBeenCalledWith(
      "org-1",
      { action: "clear_day", date: "2025-08-28" },
      EVENT_A.scope,
    );
    expect(result).toEqual({ success: true, data: { deletedCount: 2 } });
    expect(mocks.invalidateAdminShifts).toHaveBeenCalledOnce();
  });

  it("returns zero without invalidating when nothing was cleared", async () => {
    operationMocks.run.mockResolvedValue({ deletedCount: 0 });

    const result = await clearShiftsForDate(TOKEN, "2025-08-28");

    expect(result).toEqual({ success: true, data: { deletedCount: 0 } });
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("surfaces a date outside the scope's year as a validation error", async () => {
    const { ShiftAdminOperationError } = await import("@playa-os/portal-data/shifts/admin-operations");
    operationMocks.run.mockRejectedValue(
      new ShiftAdminOperationError("validation", "Shift date 2026-01-01 is outside year 2025"),
    );

    const result = await clearShiftsForDate(TOKEN, "2026-01-01");

    expect(result).toMatchObject({ success: false, error: "Shift date 2026-01-01 is outside year 2025" });
  });
});

describe("copyShiftDay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    operationMocks.run.mockReset().mockResolvedValue({ copiedCount: 1, skippedCount: 2 });
  });

  it("delegates to the canonical copy operation with the authenticated org and preserves skipped counts", async () => {
    const result = await copyShiftDay(TOKEN, "2025-12-31", "2026-01-01");
    expect(operationMocks.run).toHaveBeenCalledWith(
      "org-1",
      { action: "copy_day", sourceDate: "2025-12-31", targetDate: "2026-01-01", publish: true },
      { year: 2025 },
    );
    expect(result).toEqual({ success: true, data: { copiedCount: 1, skippedCount: 2 } });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).toHaveBeenCalledOnce();
  });

  it("preserves zero copies when all source shifts already exist", async () => {
    operationMocks.run.mockResolvedValue({ copiedCount: 0, skippedCount: 3 });
    await expect(copyShiftDay(TOKEN, "2025-08-28", "2025-08-29")).resolves.toEqual({
      success: true,
      data: { copiedCount: 0, skippedCount: 3 },
    });
  });

  it("surfaces a missing source day's validation error without invalidating", async () => {
    const { ShiftAdminOperationError } = await import("@playa-os/portal-data/shifts/admin-operations");
    operationMocks.run.mockRejectedValue(new ShiftAdminOperationError("validation", "No shifts found on source date"));
    const result = await copyShiftDay(TOKEN, "2025-08-28", "2025-08-29");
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

    const result = await notifyAssignedMembers(TOKEN);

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

  it("notifies only the rendered event's assignees (decision 4)", async () => {
    mocks.requireShiftScope.mockResolvedValue(EVENT_A);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await notifyAssignedMembers("event-a");

    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    expect(where.sql).toContain('"shifts"."event_id" = $1');
    expect(where.params[0]).toBe("event-a");
    expect(where.sql).not.toContain('"shifts"."year"');
  });

  it("notifies the annual path's untagged shifts only", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await notifyAssignedMembers(TOKEN);

    const where = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    expect(where.sql).toContain('"shifts"."year" = $1');
    expect(where.sql).toContain('"shifts"."event_id" is null');
    expect(where.params[0]).toBe(2025);
  });

  it("throws when no assignments found", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers(TOKEN);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No confirmed shift assignments to notify");
    }
  });

  it("skips non-confirmed signups", async () => {
    // SQL now filters by shiftSignups.status = 'confirmed', so cancelled/pending
    // signups are excluded at the DB level — the query returns no rows
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers(TOKEN);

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

    const result = await notifyAssignedMembers(TOKEN);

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

    const result = await notifyAssignedMembers(TOKEN);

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

    const result = await notifyAssignedMembers(TOKEN);

    expect(result.success).toBe(true);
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

    const result = await notifyAssignedMembers(TOKEN);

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

    const result = await notifyAssignedMembers(TOKEN);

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

    const result = await notifyAssignedMembers(TOKEN);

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
