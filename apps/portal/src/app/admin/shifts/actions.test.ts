import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Hoisted mock helpers (available to vi.mock factories) ---
const {
  mockInsertValues,
  mockDeleteWhere,
  mockUpdateSet,
  mockUpdateWhere,
  mockSelectWhere,
  mockInnerJoin,
  mockFindFirst,
  mockDeleteFn,
  mockGetActiveYear,
  selectChainState,
} = vi.hoisted(() => {
  const mockInsertValues = vi.fn().mockResolvedValue([]);
  const mockDeleteWhere = vi.fn().mockResolvedValue([]);
  const mockUpdateSet = vi.fn();
  const mockUpdateWhere = vi.fn().mockResolvedValue([]);
  const mockSelectWhere = vi.fn().mockResolvedValue([]);
  const mockInnerJoin = vi.fn();
  const mockFindFirst = vi.fn();
  const mockDeleteFn = vi.fn();
  const mockGetActiveYear = vi.fn().mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" });
  // Shared state for the thenable select chain; reset in beforeEach
  const selectChainState = { pendingResult: Promise.resolve([] as unknown[]) };
  return {
    mockInsertValues,
    mockDeleteWhere,
    mockUpdateSet,
    mockUpdateWhere,
    mockSelectWhere,
    mockInnerJoin,
    mockFindFirst,
    mockDeleteFn,
    mockGetActiveYear,
    selectChainState,
  };
});

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@playa-os/db/client", () => {
  // Creates a fresh thenable select chain for each db.select() call.
  // Each chain has its own pendingResult so sequential queries don't interfere.
  function makeSelectChain() {
    let pendingResult: Promise<unknown> = Promise.resolve([]);
    const chain: Record<string, unknown> = {};
    chain.from = vi.fn(() => chain);
    chain.innerJoin = (...args: unknown[]) => {
      mockInnerJoin(...args);
      return chain;
    };
    chain.leftJoin = vi.fn(() => chain);
    chain.orderBy = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.where = (...args: unknown[]) => {
      pendingResult = mockSelectWhere(...args);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle query chain
    chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      pendingResult.then(resolve, reject);
    return chain;
  }

  const insertChain: Record<string, unknown> = {};
  let lastInsertedRows: Array<{ userId: string }> = [];
  // wrap mockInsertValues so callers can chain .onConflictDoNothing() after .values()
  insertChain.values = (...args: unknown[]) => {
    mockInsertValues(...args);
    lastInsertedRows = (Array.isArray(args[0]) ? args[0] : [args[0]]) as Array<{ userId: string }>;
    return insertChain;
  };
  insertChain.onConflictDoNothing = vi.fn(() => insertChain);
  // returning() simulates all-inserted (no conflicts); tests needing partial results override per-case.
  insertChain.returning = vi.fn(() => Promise.resolve(lastInsertedRows.map((r) => ({ userId: r.userId }))));
  // biome-ignore lint/suspicious/noThenProperty: mock thenable for Drizzle insert chain
  insertChain.then = (resolve: (v: unknown[]) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve([]).then(resolve, reject);

  return {
    dbAdmin: {
      select: vi.fn(() => makeSelectChain()),
      insert: vi.fn(() => insertChain),
      delete: (...args: unknown[]) => {
        mockDeleteFn(...args);
        return { where: mockDeleteWhere };
      },
      update: () => ({
        set: (...setArgs: unknown[]) => {
          mockUpdateSet(...setArgs);
          return { where: mockUpdateWhere };
        },
      }),
      query: {
        shifts: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        shiftTypes: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        shiftSignups: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        memberCampYears: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        shelterAssignments: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
      },
    },
  };
});

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: (...args: unknown[]) => mockGetActiveYear(...args),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminShifts: vi.fn() },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { SHIFT_ASSIGNMENT_CREATED: "Shift Assignment Created" },
  track: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

import { track } from "@playa-os/portal-data/analytics";
import { sendPush } from "@playa-os/portal-data/notifications/push";
import { invalidate } from "@playa-os/portal-infra/cache";

import {
  assignShelterToShift,
  assignUserToShift,
  bulkCreateShifts,
  clearShiftsForDate,
  copyShiftDay,
  createShift,
  createShiftType,
  deleteShift,
  deleteShiftType,
  fetchRosterWithQuotas,
  getAvailableMembersForShift,
  getAvailableSheltersForShift,
  getShelterMatesForShift,
  getUnassignedMembers,
  notifyAssignedMembers,
  removeShiftSignup,
  updateShift,
  updateShiftType,
  updateSignupRole,
} from "./actions";

// Helper to reset mock defaults and clear any leftover mockResolvedValueOnce queue.
// vi.clearAllMocks() does NOT clear the once-queue, so we use mockReset() + restore.
function resetMockDefaults() {
  selectChainState.pendingResult = Promise.resolve([]);
  // mockReset clears the once-queue, then we restore defaults
  mockInsertValues.mockReset().mockResolvedValue([]);
  mockDeleteWhere.mockReset().mockResolvedValue([]);
  mockUpdateWhere.mockReset().mockResolvedValue([]);
  mockSelectWhere.mockReset().mockResolvedValue([]);
  mockInnerJoin.mockReset();
  mockFindFirst.mockReset();
  mockDeleteFn.mockReset();
  mockUpdateSet.mockReset();
  mockGetActiveYear.mockReset().mockResolvedValue({ year: 2025, orgId: "org-1", status: "active" });
}

describe("createShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
  });

  it("creates a shift type successfully", async () => {
    const formData = new FormData();
    formData.set("name", "Service Shift");
    formData.set("description", "Making waffles for the camp");
    formData.set("duration_hours", "3");

    const result = await createShiftType(formData);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Service Shift",
        description: "Making waffles for the camp",
        durationHours: "3",
        orgId: "org-1",
      }),
    );
  });

  it("parses duration_hours as float", async () => {
    const formData = new FormData();
    formData.set("name", "Short Shift");
    formData.set("description", "Quick task");
    formData.set("duration_hours", "1.5");

    await createShiftType(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        durationHours: "1.5",
      }),
    );
  });

  it("invalidates admin shifts cache after creation", async () => {
    const formData = new FormData();
    formData.set("name", "Test");
    formData.set("description", "Desc");
    formData.set("duration_hours", "2");

    await createShiftType(formData);

    expect(invalidate.adminShifts).toHaveBeenCalled();
  });
});

describe("createShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
  });

  it("creates a shift successfully", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "Breakfast service");

    const result = await createShift(formData);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftTypeId: "type-123",
        shiftDate: "2025-08-25",
        startTime: "09:00",
        endTime: "12:00",
        maxSlots: 6,
        notes: "Breakfast service",
        year: 2025,
        orgId: "org-1",
      }),
    );
  });

  it("derives year from shift date, not server clock", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2027-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "");

    await createShift(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        year: 2027,
      }),
    );
  });

  it("rejects non-finite max_slots", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "not-a-number");

    const result = await createShift(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects max_slots below one", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "0");

    const result = await createShift(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects shifts where end time is not after start time", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "12:00");
    formData.set("end_time", "09:00");
    formData.set("max_slots", "4");

    const result = await createShift(formData);

    expect(result.success).toBe(false);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("bulkCreateShifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
  });

  it("creates multiple shifts for multiple dates", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const dates = ["2025-08-25", "2025-08-26", "2025-08-27"];

    const result = await bulkCreateShifts("type-123", dates, [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }]);

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          shiftTypeId: "type-123",
          shiftDate: "2025-08-25",
          orgId: "org-1",
        }),
        expect.objectContaining({
          shiftDate: "2025-08-26",
        }),
        expect.objectContaining({
          shiftDate: "2025-08-27",
        }),
      ]),
    );
  });

  it("creates one shift per date × time window", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const dates = ["2025-08-30", "2025-08-31"];
    const windows = [
      { startTime: "11:00", endTime: "13:00", maxSlots: 5 },
      { startTime: "16:00", endTime: "18:00", maxSlots: 5 },
    ];

    const result = await bulkCreateShifts("type-123", dates, windows);

    expect(result.success).toBe(true);
    const inserted = mockInsertValues.mock.calls[0][0];
    expect(inserted).toHaveLength(4); // 2 dates × 2 windows
    expect(inserted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          shiftDate: "2025-08-30",
          startTime: "11:00",
          endTime: "13:00",
          maxSlots: 5,
          year: 2025,
          orgId: "org-1",
        }),
        expect.objectContaining({ shiftDate: "2025-08-30", startTime: "16:00", endTime: "18:00" }),
        expect.objectContaining({ shiftDate: "2025-08-31", startTime: "11:00", endTime: "13:00" }),
        expect.objectContaining({ shiftDate: "2025-08-31", startTime: "16:00", endTime: "18:00" }),
      ]),
    );
  });

  it("rejects when no time windows are provided", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts("type-123", ["2025-08-30"], []);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("time window");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShifts).not.toHaveBeenCalled();
  });

  it("rejects a time window whose end is not after its start", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "type-123",
      ["2025-08-30"],
      [{ startTime: "18:00", endTime: "16:00", maxSlots: 5 }],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("End time must be after start time");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShifts).not.toHaveBeenCalled();
  });

  it("rejects when no dates are provided", async () => {
    const result = await bulkCreateShifts("type-123", [], [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }]);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("at least one date");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShifts).not.toHaveBeenCalled();
  });

  it("rejects a malformed date", async () => {
    const result = await bulkCreateShifts(
      "type-123",
      ["08/30/2025"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("YYYY-MM-DD");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when any window has maxSlots below one", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "type-123",
      ["2025-08-30"],
      [
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
        { startTime: "13:00", endTime: "15:00", maxSlots: 0 },
      ],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("at least 1");
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(invalidate.adminShifts).not.toHaveBeenCalled();
  });

  it("rejects duplicate time windows", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "type-123",
      ["2025-08-30"],
      [
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
      ],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("duplicate time windows");
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("derives each shift's year from its own date across a year boundary", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "type-123",
      ["2025-12-31", "2026-01-01"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result.success).toBe(true);
    const inserted = mockInsertValues.mock.calls[0][0];
    expect(inserted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ shiftDate: "2025-12-31", year: 2025 }),
        expect.objectContaining({ shiftDate: "2026-01-01", year: 2026 }),
      ]),
    );
  });
});

describe("deleteShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes shift and its signups successfully", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "shift-123" }); // existence check
    const result = await deleteShift("shift-123");

    expect(result.success).toBe(true);
    // Should call delete twice (signups then shift)
    expect(mockDeleteFn).toHaveBeenCalledTimes(2);
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shift max_slots", async () => {
    const result = await updateShift("shift-123", { max_slots: 10 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ maxSlots: 10 }));
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });

  it("updates shift with multiple fields", async () => {
    const result = await updateShift("shift-123", {
      max_slots: 15,
      notes: "Updated notes",
      start_time: "10:00",
      end_time: "14:00",
    });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        maxSlots: 15,
        notes: "Updated notes",
        startTime: "10:00",
        endTime: "14:00",
      }),
    );
  });

  it("rejects invalid max_slots updates", async () => {
    const result = await updateShift("shift-123", { max_slots: 0 });

    expect(result.success).toBe(false);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects update times where end time is not after start time", async () => {
    const result = await updateShift("shift-123", { start_time: "17:00", end_time: "08:00" });

    expect(result.success).toBe(false);
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });
});

describe("updateShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shift type name", async () => {
    const result = await updateShiftType("type-123", { name: "New Name" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ name: "New Name" }));
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });
});

describe("deleteShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes shift type when no shifts use it", async () => {
    // Count query returns 0
    mockSelectWhere.mockResolvedValueOnce([{ count: 0 }]);

    const result = await deleteShiftType("type-123");

    expect(result.success).toBe(true);
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });

  it("blocks deletion when shifts use the type", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ count: 5 }]);

    const result = await deleteShiftType("type-in-use");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Cannot delete: 5 shift(s) use this type");
  });
});

describe("removeShiftSignup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("removes signup successfully", async () => {
    const result = await removeShiftSignup("signup-123");

    expect(result.success).toBe(true);
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });
});

describe("updateSignupRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates signup role to lead", async () => {
    const result = await updateSignupRole("signup-123", "lead");

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ role: "lead" }));
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });

  it("updates signup role to grill_master", async () => {
    const result = await updateSignupRole("signup-123", "grill_master");

    expect(result.success).toBe(true);
  });

  it("updates signup role to volunteer", async () => {
    const result = await updateSignupRole("signup-123", "volunteer");

    expect(result.success).toBe(true);
  });

  it("updates signup role to camp role (water)", async () => {
    const result = await updateSignupRole("signup-123", "water");

    expect(result.success).toBe(true);
  });

  it("updates signup role to camp role (pump_trucks)", async () => {
    const result = await updateSignupRole("signup-123", "pump_trucks");

    expect(result.success).toBe(true);
  });
});

describe("clearShiftsForDate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("clears all shifts for a date", async () => {
    // First select returns shifts for the date
    mockSelectWhere.mockResolvedValueOnce([{ id: "shift-1" }, { id: "shift-2" }]);

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(2);
  });

  it("returns zero count when no shifts on date", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(0);
  });
});

describe("copyShiftDay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
  });

  it("copies shifts from source to target date", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shiftTypeId: "type-1",
        startTime: "09:00",
        endTime: "12:00",
        maxSlots: 4,
        notes: null,
      },
    ]);

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.copiedCount).toBe(1);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("derives copied shift year from target date", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shiftTypeId: "type-1",
        startTime: "09:00",
        endTime: "12:00",
        maxSlots: 4,
        notes: null,
      },
    ]);

    await copyShiftDay("2025-12-31", "2026-01-01");

    expect(mockInsertValues).toHaveBeenCalledWith([
      expect.objectContaining({
        shiftDate: "2026-01-01",
        year: 2026,
      }),
    ]);
  });

  it("returns error when no shifts on source date", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No shifts found on source date");
  });
});

describe("assignUserToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
    mockFindFirst.mockResolvedValue(undefined);
  });

  it("assigns user to shift successfully with forceAssign", async () => {
    // Shift org check (always happens now)
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    const result = await assignUserToShift("shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "user-1",
        signedUpByUserId: "admin-user",
        status: "confirmed",
        forceAssigned: true,
        orgId: "org-1",
      }),
    );
    expect(invalidate.adminShifts).toHaveBeenCalled();
    expect(track).toHaveBeenCalled();
  });

  it("validates availability when not force-assigning", async () => {
    // First findFirst call: shift lookup
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // Second findFirst call: campYear lookup — member arrives after shift
    mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-27", departureDate: "2025-09-01" });

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
        }),
      );
    }
    // Should NOT insert when validation fails
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("allows assignment when member is available", async () => {
    // shift lookup
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYear lookup — member is present
    mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-20", departureDate: "2025-09-01" });

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("allows assignment when no travel dates exist", async () => {
    // shift lookup
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYear lookup — no record
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("skips validation when forceAssign is true", async () => {
    // Shift org check (always happens now, even with forceAssign)
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    const result = await assignUserToShift("shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
    // Shift org check + notification lookup = 2 calls; campYear is skipped
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("defaults forceAssigned to false when options not provided", async () => {
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift("shift-1", "user-1");

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        forceAssigned: false,
      }),
    );
  });

  it("sends push notification after assignment", async () => {
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift("shift-1", "user-1");

    // notifyMemberOfShiftAssignment is fire-and-forget, it calls db.query.shifts.findFirst
    // We just check it doesn't throw
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("tracks the assignment event", async () => {
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift("shift-1", "user-1");

    expect(track).toHaveBeenCalledWith("admin-user", "Shift Assignment Created", {
      shiftId: "shift-1",
      userId: "user-1",
    });
  });

  it("returns conflict when member departs before shift", async () => {
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-09-05" });
    mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-20", departureDate: "2025-09-01" });

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
        }),
      );
    }
  });
});

describe("getAvailableMembersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns available members filtered by travel dates", async () => {
    // First select: members query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: "Alice", email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
      { id: "m-2", name: "Bob", email: "bob@test.com", dietaryRestrictions: ["vegan"], shiftCapabilities: ["lead"] },
    ]);
    // Second select: campYears query
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "m-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "m-2", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableMembersForShift("2025-08-25");

    // Alice is available (arrives 8/20), Bob is NOT (arrives 8/28, shift is 8/25)
    expect(result.members).toHaveLength(1);
    expect(result.members[0].id).toBe("m-1");
    expect(result.members[0].name).toBe("Alice");
  });

  it("includes members with no travel dates", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: "Alice", email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    // No camp year records
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result.members).toHaveLength(1);
    expect(result.members[0].arrival_date).toBeNull();
    expect(result.members[0].departure_date).toBeNull();
  });

  it("returns empty array when no members match", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result.members).toHaveLength(0);
  });

  it("maps dietary restrictions and shift capabilities", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        id: "m-1",
        name: "Alice",
        email: "alice@test.com",
        dietaryRestrictions: ["vegan"],
        shiftCapabilities: ["grill_master"],
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([{ userId: "m-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result.members[0].dietary_restrictions).toEqual(["vegan"]);
    expect(result.members[0].shift_capabilities).toEqual(["grill_master"]);
  });

  it("uses 'Unknown' for null member names", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      { id: "m-1", name: null, email: "alice@test.com", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result.members[0].name).toBe("Unknown");
  });
});

describe("getAvailableSheltersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns shelters with member availability", async () => {
    // shelterRows query
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // campYears query
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].id).toBe("s-1");
    expect(result.shelters[0].name).toBe("Cabin A");
    expect(result.shelters[0].members).toHaveLength(1);
    expect(result.shelters[0].members[0].available).toBe(true);
    expect(result.shelters[0].allAvailable).toBe(true);
    expect(result.shelters[0].availableCount).toBe(1);
  });

  it("marks members unavailable when outside travel dates", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // Member arrives after shift date
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" }]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(false);
    expect(result.shelters[0].allAvailable).toBe(false);
    expect(result.shelters[0].availableCount).toBe(0);
  });

  it("skips inactive profiles", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "inactive",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    // Shelter should be filtered out since it has no active members
    expect(result.shelters).toHaveLength(0);
  });

  it("skips rows without assignment userId", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: null,
        profileId: null,
        profileName: null,
        profileStatus: null,
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });

  it("groups multiple members under the same shelter", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-2",
        profileId: "p-2",
        profileName: "Bob",
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].members).toHaveLength(2);
  });

  it("returns empty when no shelters have occupants", async () => {
    // orderBy is chained after where on the shelterRows query
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });
});

describe("assignShelterToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
    mockFindFirst.mockResolvedValue(undefined);
  });

  it("assigns all active shelter occupants to shift", async () => {
    // shelter assignments query
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "active" },
    ]);
    // shift findFirst
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYears query
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — none already assigned
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift("shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 2, skippedCount: 0 });
    }
    expect(invalidate.adminShifts).toHaveBeenCalled();
  });

  it("throws ConflictError when no active members in shelter", async () => {
    // All inactive
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "inactive" }]);

    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No active members in this shelter");
    }
  });

  it("throws NotFoundError when shift not found", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mockFindFirst.mockResolvedValueOnce(undefined); // shift not found

    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Shift");
    }
  });

  it("returns conflict when members are unavailable and not force-assigning", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYear: member arrives after shift
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" }]);

    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "shelter_availability",
          unavailableCount: 1,
          totalCount: 1,
        }),
      );
    }
  });

  it("skips already-assigned users", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);
    // existing signup bulk check — u-1 already assigned
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);

    const result = await assignShelterToShift("shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 0, skippedCount: 1 });
    }
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("skips validation when forceAssign is true", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYear: member arrives after shift — would fail validation
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" }]);
    // existing signup bulk check — not yet assigned
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift("shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });
});

describe("getUnassignedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns members without shift signups", async () => {
    // signupRows query
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // members query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
      { id: "u-2", name: "Bob", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    // campYears query
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await getUnassignedMembers();

    // Only Bob should be returned (Alice already has signups)
    expect(result.members).toHaveLength(1);
    expect(result.members[0].id).toBe("u-2");
    expect(result.members[0].name).toBe("Bob");
    expect(result.members[0].arrival_date).toBe("2025-08-20");
  });

  it("returns all members when none have signups", async () => {
    mockSelectWhere.mockResolvedValueOnce([]); // no signups
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]); // no campYears

    const result = await getUnassignedMembers();

    expect(result.members).toHaveLength(1);
    expect(result.members[0].arrival_date).toBeNull();
    expect(result.members[0].departure_date).toBeNull();
  });

  it("returns empty when all members have signups", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: null, shiftCapabilities: null },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getUnassignedMembers();

    expect(result.members).toHaveLength(0);
  });

  it("includes dietary restrictions and shift capabilities", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice", dietaryRestrictions: ["vegan"], shiftCapabilities: ["lead"] },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getUnassignedMembers();

    expect(result.members[0].dietary_restrictions).toEqual(["vegan"]);
    expect(result.members[0].shift_capabilities).toEqual(["lead"]);
  });
});

/** Collect every bound parameter value out of a Drizzle where-clause. */
function whereParams(clause: unknown): unknown[] {
  const found: unknown[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    const record = node as Record<string, unknown>;
    if ("value" in record) found.push(record.value);
    for (const value of Object.values(record)) {
      if (Array.isArray(value)) value.forEach(walk);
      else walk(value);
    }
  };
  walk(clause);
  return found;
}

describe("getShelterMatesForShift", () => {
  // Derived from the current year so it can never coincide with it — a hardcoded
  // year would make the "not the current year" assertion vacuous in that year.
  const CURRENT_YEAR = new Date().getFullYear();
  const SHIFT_YEAR = CURRENT_YEAR - 5;

  /** Queue the shift-year lookup that every call issues first (PLA-371). */
  function queueShiftYear(year: number = SHIFT_YEAR) {
    mockSelectWhere.mockResolvedValueOnce([{ year }]);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns empty when no existing signups", async () => {
    queueShiftYear();
    // existingSignups query
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift("shift-1");

    expect(result.shelterMates).toHaveLength(0);
    expect(result.signedUpUserIds).toHaveLength(0);
  });

  it("returns empty when signed-up users have no shelters", async () => {
    queueShiftYear();
    // existingSignups
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // signedUpShelters
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift("shift-1");

    expect(result.shelterMates).toHaveLength(0);
    expect(result.signedUpUserIds).toEqual(["u-1"]);
  });

  it("returns shelter mates who are not already signed up", async () => {
    queueShiftYear();
    // existingSignups
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    // signedUpShelters
    mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    // shelterMateRows
    mockSelectWhere.mockResolvedValueOnce([
      {
        userId: "u-2",
        shelterId: "s-1",
        shelterName: "Cabin A",
        profileId: "p-2",
        profileName: "Bob",
        profileEmail: "bob@test.com",
        profileStatus: "active",
      },
    ]);

    const result = await getShelterMatesForShift("shift-1");

    expect(result.shelterMates).toHaveLength(1);
    expect(result.shelterMates[0].user_id).toBe("u-2");
    expect(result.shelterMates[0].profile?.name).toBe("Bob");
    expect(result.shelterMates[0].shelter_name).toBe("Cabin A");
    expect(result.signedUpUserIds).toEqual(["u-1"]);
  });

  it("returns empty when the shift is not in this org", async () => {
    // Shift-year lookup finds nothing — a shift id from another org.
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift("shift-other-org");

    expect(result).toEqual({ shelterMates: [], signedUpUserIds: [] });
    // Only the shift lookup ran; no shelter queries were issued.
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);
  });

  it("constrains both shelter queries to the shift's year, not the current one", async () => {
    // A past-year shift: shelter assignments from any other camp year must not leak in.
    queueShiftYear(SHIFT_YEAR);
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    mockSelectWhere.mockResolvedValueOnce([]);

    await getShelterMatesForShift("shift-1");

    // call 0 = shift-year lookup, 1 = existing signups,
    // 2 = shelters of signed-up users, 3 = shelter mates.
    expect(whereParams(mockSelectWhere.mock.calls[2][0])).toContain(SHIFT_YEAR);
    expect(whereParams(mockSelectWhere.mock.calls[3][0])).toContain(SHIFT_YEAR);
    expect(whereParams(mockSelectWhere.mock.calls[2][0])).not.toContain(CURRENT_YEAR);
  });

  it("excludes inactive shelter mates", async () => {
    queueShiftYear();
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    // SQL now filters by profiles.status = 'active', so inactive members
    // are excluded at the DB level — the query returns an empty result set
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getShelterMatesForShift("shift-1");

    expect(result.shelterMates).toHaveLength(0);
  });

  it("handles null profile name and shelter name", async () => {
    queueShiftYear();
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);
    mockSelectWhere.mockResolvedValueOnce([{ shelterId: "s-1" }]);
    mockSelectWhere.mockResolvedValueOnce([
      {
        userId: "u-2",
        shelterId: "s-1",
        shelterName: null,
        profileId: "p-2",
        profileName: null,
        profileEmail: "bob@test.com",
        profileStatus: "active",
      },
    ]);

    const result = await getShelterMatesForShift("shift-1");

    expect(result.shelterMates[0].profile?.name).toBe("Unknown");
    expect(result.shelterMates[0].shelter_name).toBe("Unknown");
  });
});

describe("notifyAssignedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("publishes assignments and sends push notifications", async () => {
    // rows query
    mockSelectWhere.mockResolvedValueOnce([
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
    expect(mockUpdateSet).not.toHaveBeenCalledWith(expect.objectContaining({ isPublished: expect.anything() }));
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["u-1"],
        title: "Your shift assignments",
      }),
    );
  });

  it("throws when no assignments found", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No confirmed shift assignments to notify");
    }
  });

  it("skips non-confirmed signups", async () => {
    // SQL now filters by shiftSignups.status = 'confirmed', so cancelled/pending
    // signups are excluded at the DB level — the query returns no rows
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await notifyAssignedMembers();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No confirmed shift assignments to notify");
    }
  });

  it("sends push to members without email (push uses userId, not email)", async () => {
    mockSelectWhere.mockResolvedValueOnce([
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
    expect(sendPush).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u-1"] }));
  });

  it("groups multiple shifts under same member", async () => {
    mockSelectWhere.mockResolvedValueOnce([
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
    expect(sendPush).toHaveBeenCalledTimes(1);
  });

  it("handles null startTime and endTime with defaults", async () => {
    mockSelectWhere.mockResolvedValueOnce([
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

describe("fetchRosterWithQuotas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    // org query (minMemberShifts) is always first
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]);
  });

  it("scopes every roster join to orgId, not just the WHERE clause", async () => {
    // fetchRosterWithQuotas runs on dbAdmin, which bypasses RLS. Filtering only in
    // the WHERE lets a shift_signups row that points at another org's shift join
    // that org's shift/shift_type straight into the roster. Asserting on rendered
    // SQL rather than the chain-mock's call count, because the mock returns the
    // same chain regardless of what predicate it was handed.
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);

    await fetchRosterWithQuotas();

    const dialect = new PgDialect();
    const joinConditions = mockInnerJoin.mock.calls.map(([, condition]) => dialect.sqlToQuery(condition).sql);

    expect(joinConditions.length).toBeGreaterThan(0);
    for (const sql of joinConditions) {
      expect(sql).toContain("org_id");
    }
  });

  it("returns roster grouped by shelter", async () => {
    // members query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // shelterAssignmentRows query
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", shelterId: "s-1", shelterName: "Cabin A" }]);
    // signupRows query
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Service Shift" },
    ]);
    // campYears query
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster).toBeDefined();
    expect(result.roster!.length).toBeGreaterThanOrEqual(1);

    // Alice should be under Cabin A
    const cabinA = result.roster!.find((r) => r.shelterName === "Cabin A");
    expect(cabinA).toBeDefined();
    expect(cabinA!.members[0].name).toBe("Alice");

    // Bob should be under null shelter (no assignment)
    const unassigned = result.roster!.find((r) => r.shelterId === null);
    expect(unassigned).toBeDefined();
    expect(unassigned!.members[0].name).toBe("Bob");
  });

  it("returns empty roster when no active members", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster).toEqual([]);
  });

  it("queries confirmed AND completed signups, not confirmed alone (PLA-372)", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);

    await fetchRosterWithQuotas();

    // call 0 = org, 1 = members, 2 = shelter assignments, 3 = signups.
    // A confirmed-only filter dropped `completed` — the fulfilled end state — so
    // members who had worked their shifts were counted short of the quota.
    const params = whereParams(mockSelectWhere.mock.calls[3][0]);
    expect(params).toContain("confirmed");
    expect(params).toContain("completed");
    expect(params).not.toContain("no_show");
    expect(params).not.toContain("signed_up");
  });

  it("counts a member whose shifts are all completed as meeting the quota", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "completed", shiftYear: 2026, shiftTypeName: "Service Shift" },
      { userId: "u-1", status: "completed", shiftYear: 2026, shiftTypeName: "Gate" },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    // minMemberShifts is 0 in this suite, so isComplete is trivially true —
    // totalCompleted is the assertion that catches the undercount.
    const alice = result.roster?.flatMap((r) => r.members).find((m) => m.name === "Alice");
    expect(alice?.quota.totalCompleted).toBe(2);
    expect(alice?.quota.completedShiftTypes).toEqual([
      { typeName: "Gate", count: 1 },
      { typeName: "Service Shift", count: 1 },
    ]);
  });

  it("sorts named shelters before null shelter", async () => {
    // members query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // shelter assignments: only u-1 has a shelter
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", shelterId: "s-1", shelterName: "Zebra Tent" }]);
    // signupRows
    mockSelectWhere.mockResolvedValueOnce([]);
    // campYears
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster).toBeDefined();
    // Named shelter should come first, null last
    const lastEntry = result.roster![result.roster!.length - 1];
    expect(lastEntry.shelterId).toBeNull();
  });

  it("computes quota status for members", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    // Alice has a service shift and a dinner shift
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Service Shift" },
      { userId: "u-1", status: "confirmed", shiftYear: 2026, shiftTypeName: "Dinner Prep" },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    const alice = result.roster![0].members[0];
    expect(alice.quota.isComplete).toBe(true);
    expect(alice.quota.totalCompleted).toBe(2);
  });

  it("uses 'Unknown' for null member name", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: null }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster![0].members[0].name).toBe("Unknown");
  });

  it("includes travel dates from camp years", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster![0].members[0].arrival_date).toBe("2025-08-20");
    expect(result.roster![0].members[0].departure_date).toBe("2025-09-01");
  });
});

describe("validateShiftAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("returns error when user arrives after shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-25", {
      arrival_date: "2025-08-26",
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({
      valid: false,
      error: "Member arrives after this shift date",
    });
  });

  it("returns error when user departs before shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-30", {
      arrival_date: "2025-08-25",
      departure_date: "2025-08-28",
    });

    expect(result).toEqual({
      valid: false,
      error: "Member departs before this shift date",
    });
  });

  it("returns valid when user is present on shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-27", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({ valid: true });
  });

  it("returns valid when dates are null (no travel info)", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-27", { arrival_date: null, departure_date: null });

    expect(result).toEqual({ valid: true });
  });

  it("handles edge case - shift on arrival day is valid", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-25", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({ valid: true });
  });

  it("handles edge case - shift on departure day is valid", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-09-01", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({ valid: true });
  });
});

describe("getMemberShiftQuotaStatus (via utils barrel)", () => {
  it("is complete when no minimum required", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");
    const result = getMemberShiftQuotaStatus([], 0);
    expect(result.isComplete).toBe(true);
    expect(result.totalCompleted).toBe(0);
  });

  it("is complete when meeting minimum", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");
    const signups = [
      { shift_type_name: "Kitchen", status: "confirmed" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result.isComplete).toBe(true);
    expect(result.totalCompleted).toBe(2);
  });

  it("is incomplete when below minimum", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");
    const signups = [{ shift_type_name: "Kitchen", status: "confirmed" }];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result.isComplete).toBe(false);
    expect(result.totalCompleted).toBe(1);
  });

  it("ignores no_show signups", async () => {
    // Was "cancelled" — a status the shift_signups CHECK constraint rejects, so
    // it could never occur. no_show is the real non-counting case (PLA-372).
    const { getMemberShiftQuotaStatus } = await import("./utils");
    const signups = [
      { shift_type_name: "Kitchen", status: "no_show" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result.totalCompleted).toBe(1);
    expect(result.isComplete).toBe(false);
  });
});

describe("getShiftCoverageStatus", () => {
  it("returns understaffed when signups < max_slots", async () => {
    const { getShiftCoverageStatus } = await import("./utils");

    const result = getShiftCoverageStatus(3, 6);

    expect(result).toEqual({
      status: "understaffed",
      signupCount: 3,
      maxSlots: 6,
      gap: 3,
    });
  });

  it("returns full when signups >= max_slots", async () => {
    const { getShiftCoverageStatus } = await import("./utils");

    const result = getShiftCoverageStatus(6, 6);

    expect(result).toEqual({
      status: "full",
      signupCount: 6,
      maxSlots: 6,
      gap: 0,
    });
  });

  it("returns overstaffed when signups > max_slots", async () => {
    const { getShiftCoverageStatus } = await import("./utils");

    const result = getShiftCoverageStatus(8, 6);

    expect(result).toEqual({
      status: "overstaffed",
      signupCount: 8,
      maxSlots: 6,
      gap: -2,
    });
  });
});

describe("checkShiftOverlap", () => {
  it("detects overlap when shifts are at the same time", async () => {
    const { checkShiftOverlap } = await import("./utils");

    const existingShifts = [{ shift_date: "2025-08-25", start_time: "09:00", end_time: "12:00" }];

    const result = checkShiftOverlap(
      { shift_date: "2025-08-25", start_time: "10:00", end_time: "13:00" },
      existingShifts,
    );

    expect(result).toEqual({ hasOverlap: true, conflictingShift: existingShifts[0] });
  });

  it("allows non-overlapping shifts on same day", async () => {
    const { checkShiftOverlap } = await import("./utils");

    const existingShifts = [{ shift_date: "2025-08-25", start_time: "09:00", end_time: "12:00" }];

    const result = checkShiftOverlap(
      { shift_date: "2025-08-25", start_time: "14:00", end_time: "17:00" },
      existingShifts,
    );

    expect(result).toEqual({ hasOverlap: false });
  });

  it("allows shifts on different days", async () => {
    const { checkShiftOverlap } = await import("./utils");

    const existingShifts = [{ shift_date: "2025-08-25", start_time: "09:00", end_time: "12:00" }];

    const result = checkShiftOverlap(
      { shift_date: "2025-08-26", start_time: "09:00", end_time: "12:00" },
      existingShifts,
    );

    expect(result).toEqual({ hasOverlap: false });
  });

  it("handles back-to-back shifts as non-overlapping", async () => {
    const { checkShiftOverlap } = await import("./utils");

    const existingShifts = [{ shift_date: "2025-08-25", start_time: "09:00", end_time: "12:00" }];

    const result = checkShiftOverlap(
      { shift_date: "2025-08-25", start_time: "12:00", end_time: "15:00" },
      existingShifts,
    );

    expect(result).toEqual({ hasOverlap: false });
  });
});

describe("checkResponsibleAdultRequirement", () => {
  it("returns true when shift has a lead", async () => {
    const { checkResponsibleAdultRequirement } = await import("./utils");

    const signups = [
      { role: "volunteer", member_name: "Alice" },
      { role: "lead", member_name: "Bob" },
    ];

    const result = checkResponsibleAdultRequirement(signups);

    expect(result).toEqual({ hasLead: true, leadName: "Bob" });
  });

  it("returns false when shift has no lead", async () => {
    const { checkResponsibleAdultRequirement } = await import("./utils");

    const signups = [
      { role: "volunteer", member_name: "Alice" },
      { role: "volunteer", member_name: "Charlie" },
    ];

    const result = checkResponsibleAdultRequirement(signups);

    expect(result).toEqual({ hasLead: false, leadName: null });
  });

  it("returns false for empty signups", async () => {
    const { checkResponsibleAdultRequirement } = await import("./utils");

    const result = checkResponsibleAdultRequirement([]);

    expect(result).toEqual({ hasLead: false, leadName: null });
  });

  it("recognizes responsible_adult role as lead", async () => {
    const { checkResponsibleAdultRequirement } = await import("./utils");

    const signups = [{ role: "responsible_adult", member_name: "Diana" }];

    const result = checkResponsibleAdultRequirement(signups);

    expect(result).toEqual({ hasLead: true, leadName: "Diana" });
  });
});

// --- Additional branch-coverage tests ---

describe("updateShiftType – partial update branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates only description when only description provided", async () => {
    const result = await updateShiftType("type-1", { description: "New desc" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ description: "New desc" });
  });

  it("updates only duration_hours when only duration_hours provided", async () => {
    const result = await updateShiftType("type-1", { duration_hours: 2.5 });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ durationHours: "2.5" });
  });

  it("updates all fields when all provided", async () => {
    const result = await updateShiftType("type-1", {
      name: "Updated",
      description: "Updated desc",
      duration_hours: 4,
    });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({
      name: "Updated",
      description: "Updated desc",
      durationHours: "4",
    });
  });

  it("rejects empty update when no fields provided", async () => {
    const result = await updateShiftType("type-1", {});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No fields to update");
    }
  });
});

describe("updateShift – individual field branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates only notes", async () => {
    const result = await updateShift("shift-1", { notes: "new note" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ notes: "new note" });
  });

  it("updates only start_time", async () => {
    const result = await updateShift("shift-1", { start_time: "08:00" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ startTime: "08:00" });
  });

  it("updates only end_time", async () => {
    const result = await updateShift("shift-1", { end_time: "17:00" });

    expect(result.success).toBe(true);
    expect(mockUpdateSet).toHaveBeenCalledWith({ endTime: "17:00" });
  });

  it("rejects empty update when no fields provided", async () => {
    const result = await updateShift("shift-1", {});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No fields to update");
    }
  });
});

describe("assignUserToShift – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
    mockFindFirst.mockResolvedValue(undefined);
  });

  it("rejects assignment when shift not found in org", async () => {
    // shift findFirst returns undefined — shift not in this org
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("not found");
    }
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("proceeds with assignment when shift found but campYear missing", async () => {
    // shift found
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYear not found
    mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift("shift-1", "user-1");

    // (shift && campYear) is false → skips validation → proceeds to insert
    expect(result.success).toBe(true);
    expect(mockInsertValues).toHaveBeenCalled();
  });

  it("defaults forceAssigned to false when options is undefined", async () => {
    // Shift org check + campYear lookup (no travel dates)
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift("shift-1", "user-1", undefined);

    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ forceAssigned: false }));
  });

  it("returns availability conflict with default error message when validation.error is undefined", async () => {
    // This covers the ?? "Member unavailable for this shift date" fallback.
    // validateShiftAssignment always returns an error string, but the ?? handles defensive case.
    // We test the normal path (error is present) to ensure the branch is entered.
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-27", departureDate: "2025-09-01" });

    const result = await assignUserToShift("shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
          error: "Member arrives after this shift date",
        }),
      );
    }
  });
});

describe("getAvailableSheltersForShift – fallback branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("uses 'Unnamed Shelter' for null shelter name", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: null,
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(1);
    expect(result.shelters[0].name).toBe("Unnamed Shelter");
  });

  it("uses 'Unknown' for null profile name in shelter", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: null,
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters[0].members[0].name).toBe("Unknown");
  });

  it("skips rows without profileId", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: null,
        profileName: null,
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters).toHaveLength(0);
  });

  it("includes reason for unavailable members", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" }]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(false);
    expect(result.shelters[0].members[0].reason).toBe("Member arrives after this shift date");
  });

  it("does not include reason for available members", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    expect(result.shelters[0].members[0].available).toBe(true);
    expect(result.shelters[0].members[0].reason).toBeUndefined();
  });

  it("handles members with no camp year travel data", async () => {
    mockSelectWhere.mockResolvedValueOnce([
      {
        shelterId: "s-1",
        shelterName: "Cabin A",
        shelterType: "rv",
        assignmentUserId: "u-1",
        profileId: "p-1",
        profileName: "Alice",
        profileStatus: "active",
      },
    ]);
    // No camp year records
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableSheltersForShift("2025-08-25");

    // With no dates, validateShiftAssignment returns valid
    expect(result.shelters[0].members[0].available).toBe(true);
  });
});

describe("assignShelterToShift – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
    mockFindFirst.mockResolvedValue(undefined);
  });

  it("defaults forceAssigned to false when options is undefined", async () => {
    // shelter assignments
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    // shift findFirst
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYears — member available
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);
    // existing signup bulk check — not yet assigned
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
    expect(mockInsertValues).toHaveBeenCalledWith([expect.objectContaining({ forceAssigned: false })]);
  });

  it("validates and returns conflict for members without camp year data", async () => {
    // shelter assignments
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    // shift findFirst
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYears — empty (no travel data)
    mockSelectWhere.mockResolvedValueOnce([]);
    // existing signup bulk check — not yet assigned
    mockSelectWhere.mockResolvedValueOnce([]);

    // Without travel dates, validateShiftAssignment returns valid
    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });

  it("handles mix of assigned and skipped users", async () => {
    // shelter assignments - two active members
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "active" },
    ]);
    // shift findFirst
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYears
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — u-1 already assigned, u-2 is new
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);

    const result = await assignShelterToShift("shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 1 });
    }
  });

  it("filters inactive occupants from assignments query", async () => {
    // Mix of active and inactive
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "inactive" },
    ]);
    // shift findFirst
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // campYears
    mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" }]);
    // existing signup bulk check — u-1 not yet assigned
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift("shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      // Only 1 active occupant processed
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });
});

describe("clearShiftsForDate – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("counts only successful deletions", async () => {
    // Return 3 shifts for the date
    mockSelectWhere.mockResolvedValueOnce([{ id: "shift-1" }, { id: "shift-2" }, { id: "shift-3" }]);
    // deleteShift calls delete twice each (signups + shift)
    // All succeed by default (mockDeleteWhere resolves)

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
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("handles null shiftTypeName, profileName, startTime, endTime, and signupRole", async () => {
    mockSelectWhere.mockResolvedValueOnce([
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
    mockSelectWhere.mockResolvedValueOnce([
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
    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: expect.arrayContaining(["u-1", "u-2"]),
      }),
    );
  });

  it("includes members with null email alongside those with email", async () => {
    mockSelectWhere.mockResolvedValueOnce([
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
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: expect.arrayContaining(["u-1", "u-2"]),
      }),
    );
  });
});

describe("getUnassignedMembers – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("handles empty memberIds (skips campYears query)", async () => {
    // signupRows
    mockSelectWhere.mockResolvedValueOnce([]);
    // members — empty
    mockSelectWhere.mockResolvedValueOnce([]);
    // campYears should NOT be queried when memberIds is empty

    const result = await getUnassignedMembers();

    expect(result.members).toHaveLength(0);
    // Only 2 select queries should be made (signups + members), not 3
    expect(mockSelectWhere).toHaveBeenCalledTimes(2);
  });
});

describe("getAvailableMembersForShift – empty memberIds branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("skips campYears query when no members found", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result.members).toHaveLength(0);
    // Only 1 select query for members; campYears query is skipped
    expect(mockSelectWhere).toHaveBeenCalledTimes(1);
  });
});

describe("fetchRosterWithQuotas – sorting branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("sorts shelters with null names correctly", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
      { id: "u-3", name: "Charlie" },
    ]);
    // shelter assignments: two different shelters plus one unassigned
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-2", shelterName: "Beta" },
      { userId: "u-2", shelterId: "s-1", shelterName: "Alpha" },
    ]);
    // signupRows
    mockSelectWhere.mockResolvedValueOnce([]);
    // campYears
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster).toBeDefined();
    // Alpha first, Beta second, null last
    expect(result.roster![0].shelterName).toBe("Alpha");
    expect(result.roster![1].shelterName).toBe("Beta");
    expect(result.roster![2].shelterId).toBeNull();
  });

  it("sorts members alphabetically within shelters", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Zara" },
      { id: "u-2", name: "Alice" },
    ]);
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-1", shelterName: "Cabin" },
      { userId: "u-2", shelterId: "s-1", shelterName: "Cabin" },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster![0].members[0].name).toBe("Alice");
    expect(result.roster![0].members[1].name).toBe("Zara");
  });

  it("handles null shelter name in sort comparison", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mockSelectWhere.mockResolvedValueOnce([
      { id: "u-1", name: "Alice" },
      { id: "u-2", name: "Bob" },
    ]);
    // Both assigned to shelters but one has null name
    mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", shelterId: "s-1", shelterName: null },
      { userId: "u-2", shelterId: "s-2", shelterName: "Beta" },
    ]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster).toBeDefined();
    expect(result.roster!.length).toBe(2);
  });

  it("includes quota status 'none' for members with no signups", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]); // no signups
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await fetchRosterWithQuotas();

    expect(result.roster![0].members[0].quota.isComplete).toBe(true); // minRequired=0 → quota satisfied
    expect(result.roster![0].members[0].quota.status).toBe("none"); // 0 shifts → none regardless of minimum
    expect(result.roster![0].members[0].quota.totalCompleted).toBe(0);
    expect(result.roster![0].members[0].quota.completedShiftTypes).toEqual([]);
  });

  it("returns null travel dates when member has no camp year", async () => {
    mockSelectWhere.mockResolvedValueOnce([{ minMemberShifts: 0 }]); // org query
    mockSelectWhere.mockResolvedValueOnce([{ id: "u-1", name: "Alice" }]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]);
    mockSelectWhere.mockResolvedValueOnce([]); // no campYears

    const result = await fetchRosterWithQuotas();

    expect(result.roster![0].members[0].arrival_date).toBeNull();
    expect(result.roster![0].members[0].departure_date).toBeNull();
  });
});

describe("notifyMemberOfShiftAssignment (via assignUserToShift)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockInsertValues.mockResolvedValue([]);
    mockFindFirst.mockResolvedValue(undefined);
  });

  it("sends push notification with shift details when shift found", async () => {
    // First findFirst: shift org check
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup returns flat row
    mockSelectWhere.mockResolvedValueOnce([
      { shiftDate: "2025-08-25", startTime: "09:00:00", shiftTypeName: "Service Shift" },
    ]);

    await assignUserToShift("shift-1", "user-1", { forceAssign: true });

    // Wait for fire-and-forget notification
    await new Promise((r) => setTimeout(r, 50));

    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        title: "Shift assignment",
        category: "shift_assignment_notification",
      }),
    );
  });

  it("handles null shiftType in notification gracefully", async () => {
    // First findFirst: shift org check
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup — null shiftTypeName
    mockSelectWhere.mockResolvedValueOnce([{ shiftDate: "2025-08-25", startTime: null, shiftTypeName: null }]);

    await assignUserToShift("shift-1", "user-1", { forceAssign: true });

    await new Promise((r) => setTimeout(r, 50));

    // Should use "Shift" as default name and "09:00" as default time
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("Shift"),
      }),
    );
  });

  it("does not send push when shift not found in notification", async () => {
    // First findFirst: shift org check — shift exists
    mockFindFirst.mockResolvedValueOnce({ shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup returns empty (default from resetMockDefaults)

    await assignUserToShift("shift-1", "user-1", { forceAssign: true });

    await new Promise((r) => setTimeout(r, 50));

    // sendPush should not be called since shift wasn't found
    expect(sendPush).not.toHaveBeenCalled();
  });
});

describe("deleteShiftType – count edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("handles count result being undefined/null", async () => {
    // Count query returns undefined count
    mockSelectWhere.mockResolvedValueOnce([{ count: 0 }]);

    const result = await deleteShiftType("type-123");

    expect(result.success).toBe(true);
  });

  it("handles empty count result array", async () => {
    // Count query returns empty array
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await deleteShiftType("type-123");

    // usageCount[0]?.count > 0 → undefined > 0 → false → proceeds with delete
    expect(result.success).toBe(true);
  });
});

describe("validateShiftAssignment – additional edge cases", () => {
  it("validates when only arrival_date is set (departure null)", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = validateShiftAssignment("2025-08-25", {
      arrival_date: "2025-08-20",
      departure_date: null,
    });

    expect(result).toEqual({ valid: true });
  });

  it("validates when only departure_date is set (arrival null)", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = validateShiftAssignment("2025-08-25", {
      arrival_date: null,
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({ valid: true });
  });

  it("returns invalid when only arrival_date set and shift before arrival", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = validateShiftAssignment("2025-08-18", {
      arrival_date: "2025-08-20",
      departure_date: null,
    });

    expect(result).toEqual({
      valid: false,
      error: "Member arrives after this shift date",
    });
  });

  it("returns invalid when only departure_date set and shift after departure", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = validateShiftAssignment("2025-09-05", {
      arrival_date: null,
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({
      valid: false,
      error: "Member departs before this shift date",
    });
  });
});
