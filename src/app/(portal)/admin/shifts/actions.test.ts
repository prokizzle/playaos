import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Hoisted mock helpers (available to vi.mock factories) ---
const {
  mockInsertValues,
  mockDeleteWhere,
  mockUpdateSet,
  mockUpdateWhere,
  mockSelectWhere,
  mockFindFirst,
  mockDeleteFn,
} = vi.hoisted(() => {
  const mockInsertValues = vi.fn().mockResolvedValue([]);
  const mockDeleteWhere = vi.fn().mockResolvedValue([]);
  const mockUpdateSet = vi.fn();
  const mockUpdateWhere = vi.fn().mockResolvedValue([]);
  const mockSelectWhere = vi.fn().mockResolvedValue([]);
  const mockFindFirst = vi.fn();
  const mockDeleteFn = vi.fn();
  return {
    mockInsertValues,
    mockDeleteWhere,
    mockUpdateSet,
    mockUpdateWhere,
    mockSelectWhere,
    mockFindFirst,
    mockDeleteFn,
  };
});

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@/lib/drizzle", () => {
  const selectChain: Record<string, unknown> = {};
  selectChain.from = vi.fn(() => selectChain);
  selectChain.where = mockSelectWhere;
  selectChain.innerJoin = vi.fn(() => selectChain);
  selectChain.leftJoin = vi.fn(() => selectChain);
  selectChain.orderBy = vi.fn(() => selectChain);

  const insertChain: Record<string, unknown> = {};
  insertChain.values = mockInsertValues;
  insertChain.returning = vi.fn().mockResolvedValue([]);

  return {
    db: {
      select: vi.fn(() => selectChain),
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
        shiftSignups: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        memberCampYears: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
        shelterAssignments: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
      },
    },
  };
});

vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    userId: "admin-user",
    clerkUserId: "clerk-admin",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminShifts: vi.fn() },
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: { SHIFT_ASSIGNMENT_CREATED: "Shift Assignment Created" },
  track: vi.fn(),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

import { invalidate } from "@/lib/cache";

import {
  bulkCreateShifts,
  clearShiftsForDate,
  copyShiftDay,
  createShift,
  createShiftType,
  deleteShift,
  deleteShiftType,
  removeShiftSignup,
  updateShift,
  updateShiftType,
  updateSignupRole,
} from "./actions";

describe("createShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    mockInsertValues.mockResolvedValue([]);
  });

  it("creates a shift successfully", async () => {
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
        year: new Date().getFullYear(),
        orgId: "org-1",
      }),
    );
  });

  it("includes current year in shift data", async () => {
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "");

    await createShift(formData);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        year: new Date().getFullYear(),
      }),
    );
  });
});

describe("bulkCreateShifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertValues.mockResolvedValue([]);
  });

  it("creates multiple shifts for multiple dates", async () => {
    const dates = ["2025-08-25", "2025-08-26", "2025-08-27"];

    const result = await bulkCreateShifts("type-123", dates, "09:00", "12:00", 6);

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
});

describe("deleteShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes shift and its signups successfully", async () => {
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
});

describe("updateShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

  it("returns error when no shifts on source date", async () => {
    mockSelectWhere.mockResolvedValueOnce([]);

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No shifts found on source date");
  });
});

describe("validateShiftAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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

describe("getMemberShiftQuotaStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns complete when member has both waffle and dinner shifts", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [
      { shift_type_name: "Service Shift", status: "confirmed" },
      { shift_type_name: "Dinner Prep", status: "confirmed" },
    ];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      serviceComplete: true,
      dinnerComplete: true,
      status: "complete",
      serviceCount: 1,
      dinnerCount: 1,
    });
  });

  it("returns incomplete when member has only waffle shift", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [{ shift_type_name: "Service Shift", status: "confirmed" }];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      serviceComplete: true,
      dinnerComplete: false,
      status: "incomplete",
      serviceCount: 1,
      dinnerCount: 0,
    });
  });

  it("returns incomplete when member has only dinner shift", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [{ shift_type_name: "Dinner Serving", status: "confirmed" }];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      serviceComplete: false,
      dinnerComplete: true,
      status: "incomplete",
      serviceCount: 0,
      dinnerCount: 1,
    });
  });

  it("returns none when member has no shifts", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const result = getMemberShiftQuotaStatus([]);

    expect(result).toEqual({
      serviceComplete: false,
      dinnerComplete: false,
      status: "none",
      serviceCount: 0,
      dinnerCount: 0,
    });
  });

  it("does not count cancelled signups", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [
      { shift_type_name: "Service Shift", status: "cancelled" },
      { shift_type_name: "Dinner Prep", status: "confirmed" },
    ];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      serviceComplete: false,
      dinnerComplete: true,
      status: "incomplete",
      serviceCount: 0,
      dinnerCount: 1,
    });
  });

  it("recognizes multiple dinner shift types", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [{ shift_type_name: "Dinner Cleanup", status: "confirmed" }];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result.dinnerComplete).toBe(true);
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
