vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => ({
    shifts: {
      ...(await import("@/lib/playaos/domains/shifts-legacy-planner")),
      adminWorkflow: (await import("@/lib/playaos/domains/shifts-legacy-operation")).runLegacyShiftWorkflow,
      adminOperation: (await import("@/lib/playaos/domains/shifts-legacy-operation")).runLegacyShiftOperation,
    },
  }),
}));

import { assert, beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

// Shared mock functions
const mockInsert = vi.fn();
const mockDelete = vi.fn();
const mockUpdate = vi.fn();
const mockSelect = vi.fn();
const mockEq = vi.fn();

// Create chainable mock for Supabase
function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  chain.from = vi.fn(() => chain);
  chain.select = mockSelect;
  chain.insert = mockInsert;
  chain.update = mockUpdate;
  chain.delete = vi.fn(() => chain);
  chain.eq = mockEq;
  chain.single = vi.fn().mockResolvedValue({ data: null, error: null });
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  chain.in = vi.fn(() => chain);

  return chain;
}

/** Fallback chainable mock for unhandled tables (prevents "select is not a function" errors from fire-and-forget calls). */
function createNoopTableMock() {
  const noopChain: Record<string, ReturnType<typeof vi.fn>> = {};
  noopChain.select = vi.fn(() => noopChain);
  noopChain.insert = vi.fn().mockResolvedValue({ error: null });
  noopChain.update = vi.fn(() => noopChain);
  noopChain.delete = vi.fn(() => noopChain);
  noopChain.eq = vi.fn(() => noopChain);
  noopChain.in = vi.fn(() => noopChain);
  noopChain.single = vi.fn().mockResolvedValue({ data: null, error: null });
  noopChain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  return noopChain;
}

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn().mockResolvedValue({ id: "admin-789" }),
}));

// Mock Supabase client
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    const chain = createChainableMock();
    // Support both .eq(field, value) returning promise and .eq().eq() chains
    chain.delete = vi.fn(() => ({
      eq: mockDelete,
    }));
    chain.update = vi.fn(() => ({
      eq: mockUpdate,
    }));
    return Promise.resolve(chain);
  }),
}));

import {
  assignUserToShift,
  bulkCreateShifts,
  clearShiftsForDate,
  copyShiftDay,
  createShift,
  createShiftType,
  deleteShift,
  deleteShiftType,
  getUnassignedMembers,
  removeShiftSignup,
  updateShift,
  updateShiftType,
  updateSignupRole,
} from "./actions";

describe("createShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("creates a shift type successfully", async () => {
    const formData = new FormData();
    formData.set("name", "Waffle Service");
    formData.set("description", "Making waffles for the camp");
    formData.set("duration_hours", "3");

    const result = await createShiftType(formData);

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalledWith({
      name: "Waffle Service",
      description: "Making waffles for the camp",
      duration_hours: 3,
    });
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "Duplicate name" } });

    const formData = new FormData();
    formData.set("name", "Existing Type");
    formData.set("description", "Description");
    formData.set("duration_hours", "2");

    const result = await createShiftType(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Duplicate name");
  });

  it("parses duration_hours as float", async () => {
    const formData = new FormData();
    formData.set("name", "Short Shift");
    formData.set("description", "Quick task");
    formData.set("duration_hours", "1.5");

    await createShiftType(formData);

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        duration_hours: 1.5,
      }),
    );
  });
});

describe("createShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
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
    expect(mockInsert).toHaveBeenCalledWith({
      shift_type_id: "type-123",
      shift_date: "2025-08-25",
      start_time: "09:00",
      end_time: "12:00",
      max_slots: 6,
      notes: "Breakfast service",
      year: 2025,
    });
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "Invalid shift_type_id" } });

    const formData = new FormData();
    formData.set("shift_type_id", "invalid-id");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "4");
    formData.set("notes", "");

    const result = await createShift(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Invalid shift_type_id");
  });

  it("takes the shift's year from its date, not the clock", async () => {
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "");

    await createShift(formData);

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        year: 2025,
      }),
    );
  });
});

describe("bulkCreateShifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
  });

  it("creates multiple shifts for multiple dates", async () => {
    const dates = ["2025-08-25", "2025-08-26", "2025-08-27"];

    const result = await bulkCreateShifts("type-123", dates, "09:00", "12:00", 6);

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalledWith([
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-25",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: 2025,
      },
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-26",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: 2025,
      },
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-27",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: 2025,
      },
    ]);
  });

  it("returns error when bulk insert fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "Bulk insert failed" } });

    const result = await bulkCreateShifts("type-123", ["2025-08-25"], "09:00", "12:00", 6);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Bulk insert failed");
  });

  it("gives each date its own year when dates cross a year boundary", async () => {
    await bulkCreateShifts("type-123", ["2025-12-31", "2026-01-01"], "09:00", "12:00", 6);
    expect(mockInsert).toHaveBeenCalledWith([
      expect.objectContaining({ shift_date: "2025-12-31", year: 2025 }),
      expect.objectContaining({ shift_date: "2026-01-01", year: 2026 }),
    ]);
  });

  it("handles empty dates array", async () => {
    const result = await bulkCreateShifts("type-123", [], "09:00", "12:00", 6);

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalledWith([]);
  });
});

describe("deleteShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDelete.mockResolvedValue({ error: null });
  });

  it("deletes shift and its signups successfully", async () => {
    const result = await deleteShift("shift-123");

    expect(result.success).toBe(true);
    // Should delete signups first (eq called with "shift_id"), then the shift (eq called with "id")
    expect(mockDelete).toHaveBeenCalledWith("id", "shift-123");
  });

  it("returns error when delete fails", async () => {
    mockDelete.mockResolvedValueOnce({ error: null }); // First call for signups
    mockDelete.mockResolvedValueOnce({ error: { message: "Shift not found" } });

    const result = await deleteShift("nonexistent-shift");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shift not found");
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates shift max_slots", async () => {
    const result = await updateShift("shift-123", { max_slots: 10 });

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith("id", "shift-123");
  });

  it("updates shift with multiple fields", async () => {
    const result = await updateShift("shift-123", {
      max_slots: 15,
      notes: "Updated notes",
      start_time: "10:00",
      end_time: "14:00",
    });

    expect(result.success).toBe(true);
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Shift not found" } });

    const result = await updateShift("nonexistent", { max_slots: 5 });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shift not found");
  });
});

describe("updateShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates shift type name", async () => {
    const result = await updateShiftType("type-123", { name: "New Name" });

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith("id", "type-123");
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Not found" } });

    const result = await updateShiftType("bad-id", { name: "X" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not found");
  });
});

describe("deleteShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // .select().eq() chain for count query
    mockSelect.mockReturnValue({ eq: vi.fn().mockResolvedValue({ count: 0 }) });
    mockDelete.mockResolvedValue({ error: null });
  });

  it("deletes shift type when no shifts use it", async () => {
    const result = await deleteShiftType("type-123");

    expect(result.success).toBe(true);
  });

  it("blocks deletion when shifts use the type", async () => {
    mockSelect.mockReturnValue({ eq: vi.fn().mockResolvedValue({ count: 5 }) });

    const result = await deleteShiftType("type-in-use");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Cannot delete: 5 shift(s) use this type");
  });
});

describe("assignUserToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    // Notification path: notifyMemberOfShiftAssignment fetches shift + profile; no-op when data is null
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: null }),
      }),
    });
  });

  it("assigns user to shift successfully with forceAssign", async () => {
    const result = await assignUserToShift("shift-123", "user-456", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalledWith({
      shift_id: "shift-123",
      user_id: "user-456",
      signed_up_by_user_id: "admin-789",
      status: "confirmed",
      force_assigned: true,
    });
  });

  it("returns error when assignment fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "User already assigned" } });

    const result = await assignUserToShift("shift-123", "user-456", { forceAssign: true });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("User already assigned");
  });

  it("sets status to confirmed for admin assignments", async () => {
    await assignUserToShift("shift-123", "user-456", { forceAssign: true });

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "confirmed",
      }),
    );
  });
});

describe("removeShiftSignup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDelete.mockResolvedValue({ error: null });
  });

  it("removes signup successfully", async () => {
    const result = await removeShiftSignup("signup-123");

    expect(result.success).toBe(true);
    expect(mockDelete).toHaveBeenCalledWith("id", "signup-123");
  });

  it("returns error when removal fails", async () => {
    mockDelete.mockResolvedValueOnce({ error: { message: "Signup not found" } });

    const result = await removeShiftSignup("nonexistent-signup");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Signup not found");
  });
});

describe("validateShiftAssignment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when user arrives after shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment(
      "2025-08-25", // shift date
      { arrival_date: "2025-08-26", departure_date: "2025-09-01" }, // arrives day after
    );

    expect(result).toEqual({
      valid: false,
      error: "Member arrives after this shift date",
    });
  });

  it("returns error when user departs before shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment(
      "2025-08-30", // shift date
      { arrival_date: "2025-08-25", departure_date: "2025-08-28" }, // departs before
    );

    expect(result).toEqual({
      valid: false,
      error: "Member departs before this shift date",
    });
  });

  it("returns valid when user is present on shift date", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment(
      "2025-08-27", // shift date
      { arrival_date: "2025-08-25", departure_date: "2025-09-01" }, // present
    );

    expect(result).toEqual({ valid: true });
  });

  it("returns valid when dates are null (no travel info)", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment("2025-08-27", { arrival_date: null, departure_date: null });

    expect(result).toEqual({ valid: true });
  });

  it("handles edge case - shift on arrival day is valid", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment(
      "2025-08-25", // shift date = arrival date
      { arrival_date: "2025-08-25", departure_date: "2025-09-01" },
    );

    expect(result).toEqual({ valid: true });
  });

  it("handles edge case - shift on departure day is valid", async () => {
    const { validateShiftAssignment } = await import("./utils");

    const result = await validateShiftAssignment(
      "2025-09-01", // shift date = departure date
      { arrival_date: "2025-08-25", departure_date: "2025-09-01" },
    );

    expect(result).toEqual({ valid: true });
  });
});

describe("getAvailableMembersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("filters members by arrival/departure dates", async () => {
    const mockProfilesData = vi.fn().mockResolvedValue({
      data: [
        { id: "1", name: "Alice", email: "alice@test.com", dietary_restrictions: null },
        { id: "2", name: "Bob", email: "bob@test.com", dietary_restrictions: null },
        { id: "3", name: "Charlie", email: "charlie@test.com", dietary_restrictions: null },
      ],
      error: null,
    });

    const mockCampYearsData = vi.fn().mockResolvedValue({
      data: [
        { user_id: "1", arrival_date: "2025-08-24", departure_date: "2025-09-02" },
        { user_id: "2", arrival_date: "2025-08-27", departure_date: "2025-09-01" }, // arrives after shift
        { user_id: "3", arrival_date: "2025-08-24", departure_date: "2025-08-24" }, // departs before shift
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockProfilesData()),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockCampYearsData()),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableMembersForShift } = await import("./actions");

    const result = await getAvailableMembersForShift("2025-08-25");

    // Only Alice should be available (Bob arrives 8/27, Charlie departs 8/24)
    expect(result).toEqual({
      members: [
        {
          id: "1",
          name: "Alice",
          email: "alice@test.com",
          dietary_restrictions: null,
          arrival_date: "2025-08-24",
          departure_date: "2025-09-02",
        },
      ],
    });
  });

  it("returns error when database query fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: null, error: { message: "Database error" } })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableMembersForShift } = await import("./actions");

    const result = await getAvailableMembersForShift("2025-08-25");

    expect(result).toEqual({ error: "Database error" });
  });
});

describe("getMemberShiftQuotaStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns complete when member has both waffle and dinner shifts", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [
      { shift_type_name: "Waffle Service", status: "confirmed" },
      { shift_type_name: "Dinner Prep", status: "confirmed" },
    ];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      waffleComplete: true,
      dinnerComplete: true,
      status: "complete",
      waffleCount: 1,
      dinnerCount: 1,
    });
  });

  it("returns incomplete when member has only waffle shift", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [{ shift_type_name: "Waffle Service", status: "confirmed" }];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      waffleComplete: true,
      dinnerComplete: false,
      status: "incomplete",
      waffleCount: 1,
      dinnerCount: 0,
    });
  });

  it("returns incomplete when member has only dinner shift", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [{ shift_type_name: "Dinner Serving", status: "confirmed" }];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      waffleComplete: false,
      dinnerComplete: true,
      status: "incomplete",
      waffleCount: 0,
      dinnerCount: 1,
    });
  });

  it("returns none when member has no shifts", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const result = getMemberShiftQuotaStatus([]);

    expect(result).toEqual({
      waffleComplete: false,
      dinnerComplete: false,
      status: "none",
      waffleCount: 0,
      dinnerCount: 0,
    });
  });

  it("does not count cancelled signups", async () => {
    const { getMemberShiftQuotaStatus } = await import("./utils");

    const signups = [
      { shift_type_name: "Waffle Service", status: "cancelled" },
      { shift_type_name: "Dinner Prep", status: "confirmed" },
    ];

    const result = getMemberShiftQuotaStatus(signups);

    expect(result).toEqual({
      waffleComplete: false,
      dinnerComplete: true,
      status: "incomplete",
      waffleCount: 0,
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

describe("updateSignupRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates signup role to lead", async () => {
    const result = await updateSignupRole("signup-123", "lead");

    expect(result.success).toBe(true);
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

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Update failed" } });

    const result = await updateSignupRole("signup-123", "lead");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });
});

describe("clearShiftsForDate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDelete.mockResolvedValue({ error: null });
  });

  it("clears all shifts for a date", async () => {
    // Mock select to return shifts, then mock delete for each
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: [{ id: "shift-1" }, { id: "shift-2" }], error: null }),
      }),
    });

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(2);
  });

  it("returns zero count when no shifts on date", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });

    const result = await clearShiftsForDate("2025-08-28");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.deletedCount).toBe(0);
  });
});

describe("copyShiftDay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("copies shifts from source to target date", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({
          data: [
            {
              shift_type_id: "type-1",
              start_time: "09:00",
              end_time: "12:00",
              max_slots: 4,
              notes: null,
            },
          ],
          error: null,
        }),
      }),
    });
    mockInsert.mockResolvedValue({ error: null });

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.copiedCount).toBe(1);
    expect(mockInsert).toHaveBeenCalled();
  });

  it("returns error when no shifts on source date", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No shifts found on source date");
  });

  it("returns error when insert fails", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({
          data: [
            {
              shift_type_id: "type-1",
              start_time: "09:00",
              end_time: "12:00",
              max_slots: 4,
              notes: null,
            },
          ],
          error: null,
        }),
      }),
    });
    mockInsert.mockResolvedValue({ error: { message: "Insert failed" } });

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Insert failed");
  });
});

describe("publishShiftAssignments", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends notifications to all members with confirmed signups", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Waffle Service" },
          shift_signups: [
            { user_id: "user-1", status: "confirmed", profile: { name: "Alice", email: "alice@test.com" } },
            { user_id: "user-2", status: "confirmed", profile: { name: "Bob", email: "bob@test.com" } },
          ],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => mockSelectShifts()),
        })),
        update: vi.fn(() => ({
          eq: vi.fn().mockResolvedValue({ error: null }),
        })),
      })),
    });

    // Mock sendBulkEmails
    const mockSendBulkEmails = vi.fn().mockResolvedValue({ succeeded: 2, failed: 0, total: 2 });
    vi.doMock("@/lib/email/client", () => ({
      sendBulkEmails: mockSendBulkEmails,
    }));

    const { publishShiftAssignments } = await import("./actions");

    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.notificationsSent).toBeGreaterThanOrEqual(0);
  });

  it("reads and publishes the bound year's shifts, not the clock year", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
    try {
      const selectEq = vi.fn().mockResolvedValue({
        data: [
          {
            id: "shift-1",
            shift_date: "2027-08-25",
            start_time: "09:00",
            end_time: "12:00",
            shift_type: { name: "Waffle Service" },
            shift_signups: [
              { user_id: "user-1", status: "confirmed", profile: { name: "Alice", email: "alice@test.com" } },
            ],
          },
        ],
        error: null,
      });
      const updateEq = vi.fn().mockResolvedValue({ error: null });
      const { createClient } = await import("@/lib/supabase/server");
      (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        from: vi.fn(() => ({ select: vi.fn(() => ({ eq: selectEq })), update: vi.fn(() => ({ eq: updateEq })) })),
      });
      vi.doMock("@/lib/email/client", () => ({
        sendBulkEmails: vi.fn().mockResolvedValue({ succeeded: 1, failed: 0, total: 1 }),
      }));

      const { publishShiftAssignments } = await import("./actions");
      const result = await publishShiftAssignments(2027);

      expect(result.success).toBe(true);
      expect(selectEq).toHaveBeenCalledWith("year", 2027);
      expect(updateEq).toHaveBeenCalledWith("year", 2027);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns error when no confirmed signups exist", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => mockSelectShifts()),
        })),
      })),
    });

    const { publishShiftAssignments } = await import("./actions");

    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No confirmed shift assignments to notify");
  });

  it("returns error when database query fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ data: null, error: { message: "Database error" } })),
        })),
      })),
    });

    const { publishShiftAssignments } = await import("./actions");

    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Database error");
  });
});

describe("getUnassignedMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns members without shift assignments", async () => {
    // Mock signups - only user-1 has a confirmed signup
    const mockSignupsSelect = vi.fn().mockResolvedValue({
      data: [{ user_id: "user-1", shift: { year: new Date().getFullYear() } }],
      error: null,
    });

    // Mock profiles - three members total
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        { id: "user-1", name: "Assigned User", dietary_restrictions: null, shift_capabilities: null },
        { id: "user-2", name: "Unassigned User", dietary_restrictions: null, shift_capabilities: null },
        { id: "user-3", name: "Another Unassigned", dietary_restrictions: null, shift_capabilities: null },
      ],
      error: null,
    });

    // Mock camp years - empty (no travel dates)
    const mockCampYearsSelect = vi.fn().mockResolvedValue({
      data: [],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => mockSignupsSelect()),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockProfilesSelect()),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockCampYearsSelect()),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const result = await getUnassignedMembers();

    expect(result.error).toBeUndefined();
    expect(result.members).toHaveLength(2);
    expect(result.members?.map((m) => m.name)).toEqual(["Unassigned User", "Another Unassigned"]);
  });

  it("returns error when profiles query fails", async () => {
    const mockSignupsSelect = vi.fn().mockResolvedValue({ data: [], error: null });
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Database error" },
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => mockSignupsSelect()),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockProfilesSelect()),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: [], error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const result = await getUnassignedMembers();

    expect(result).toEqual({ error: "Database error" });
  });

  it("returns all members when no signups exist", async () => {
    const mockSignupsSelect = vi.fn().mockResolvedValue({ data: [], error: null });
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        { id: "user-1", name: "User 1", dietary_restrictions: null, shift_capabilities: null },
        { id: "user-2", name: "User 2", dietary_restrictions: null, shift_capabilities: null },
      ],
      error: null,
    });

    const mockCampYearsSelect = vi.fn().mockResolvedValue({ data: [], error: null });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => mockSignupsSelect()),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockProfilesSelect()),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => mockCampYearsSelect()),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const result = await getUnassignedMembers();

    expect(result.error).toBeUndefined();
    expect(result.members).toHaveLength(2);
  });
});

describe("assignUserToShift - validation path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates availability and returns conflict error when member arrives after shift", async () => {
    const mockInsertResult = vi.fn().mockResolvedValue({ error: null });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { shift_date: "2025-08-25" },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { arrival_date: "2025-08-27", departure_date: "2025-09-01" },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return { insert: mockInsertResult };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member arrives after this shift date");
    // Should NOT have attempted to insert
    expect(mockInsertResult).not.toHaveBeenCalled();
  });

  it("validates availability and returns conflict error when member departs before shift", async () => {
    const mockInsertResult = vi.fn().mockResolvedValue({ error: null });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { shift_date: "2025-08-30" },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { arrival_date: "2025-08-25", departure_date: "2025-08-28" },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return { insert: mockInsertResult };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member departs before this shift date");
    expect(mockInsertResult).not.toHaveBeenCalled();
  });

  it("proceeds with assignment when validation passes (no forceAssign)", async () => {
    const mockInsertResult = vi.fn().mockResolvedValue({ error: null });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { shift_date: "2025-08-27" },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { arrival_date: "2025-08-25", departure_date: "2025-09-01" },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return { insert: mockInsertResult };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456");

    expect(result.success).toBe(true);
    expect(mockInsertResult).toHaveBeenCalledWith({
      shift_id: "shift-123",
      user_id: "user-456",
      signed_up_by_user_id: "admin-789",
      status: "confirmed",
    });
  });

  it("skips validation when shift data is null", async () => {
    const mockInsertResult = vi.fn().mockResolvedValue({ error: null });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: null,
                  error: { message: "not found" },
                }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { arrival_date: "2025-08-25", departure_date: "2025-09-01" },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return { insert: mockInsertResult };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456");

    // Should proceed without validation error because shift is null
    expect(result.success).toBe(true);
    expect(mockInsertResult).toHaveBeenCalled();
  });
});

describe("publishShiftAssignments - no confirmed signups after filtering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns error when shifts exist but all signups are non-confirmed", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Waffle Service" },
          shift_signups: [
            { user_id: "user-1", status: "cancelled", role: null, profile: { name: "Alice", email: "alice@test.com" } },
            { user_id: "user-2", status: "pending", role: null, profile: { name: "Bob", email: "bob@test.com" } },
          ],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => mockSelectShifts()),
        })),
      })),
    });

    const { publishShiftAssignments } = await import("./actions");
    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No confirmed shift assignments to notify");
  });

  it("groups multiple shifts for the same member", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Waffle Service" },
          shift_signups: [
            {
              user_id: "user-1",
              status: "confirmed",
              role: "lead",
              profile: { name: "Alice Smith", email: "alice@test.com" },
            },
          ],
        },
        {
          id: "shift-2",
          shift_date: "2025-08-26",
          start_time: "14:00",
          end_time: "17:00",
          shift_type: { name: "Dinner Prep" },
          shift_signups: [
            {
              user_id: "user-1",
              status: "confirmed",
              role: null,
              profile: { name: "Alice Smith", email: "alice@test.com" },
            },
          ],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => mockSelectShifts()),
        })),
        update: vi.fn(() => ({
          eq: vi.fn().mockResolvedValue({ error: null }),
        })),
      })),
    });

    // Mock sendBulkEmails
    const mockSendBulkEmails = vi.fn().mockResolvedValue({ succeeded: 1, failed: 0, total: 1 });
    vi.doMock("@/lib/email/client", () => ({
      sendBulkEmails: mockSendBulkEmails,
    }));

    const { publishShiftAssignments } = await import("./actions");
    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(true);
    // Should have exactly 1 member (Alice) with 2 shifts grouped together
    if (result.success) expect(result.data.totalMembers).toBe(1);
  });

  it("returns error when signups are confirmed but have no email", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Waffle Service" },
          shift_signups: [
            { user_id: "user-1", status: "confirmed", role: null, profile: { name: "Alice", email: null } },
          ],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => mockSelectShifts()),
        })),
      })),
    });

    const { publishShiftAssignments } = await import("./actions");
    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No confirmed shift assignments to notify");
  });
});

describe("fetchRosterWithQuotas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns roster grouped by shelter", async () => {
    const year = 2025;
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Alice",
          arrival_date: "2025-08-24",
          departure_date: "2025-09-02",
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [
            {
              status: "confirmed",
              shift: { year, shift_type: { name: "Waffle Service" } },
            },
            {
              status: "confirmed",
              shift: { year, shift_type: { name: "Dinner Prep" } },
            },
          ],
        },
        {
          id: "user-2",
          name: "Bob",
          arrival_date: "2025-08-25",
          departure_date: "2025-09-01",
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toBeDefined();
    expect(result.roster).toHaveLength(1); // one shelter
    expect(result.roster?.[0].shelterId).toBe("shelter-1");
    expect(result.roster?.[0].shelterName).toBe("Shelter Alpha");
    expect(result.roster?.[0].members).toHaveLength(2);

    // Alice should have complete quota
    const alice = result.roster?.[0].members.find((m) => m.name === "Alice");
    expect(alice?.quota.status).toBe("complete");
    expect(alice?.quota.waffleComplete).toBe(true);
    expect(alice?.quota.dinnerComplete).toBe(true);

    // Bob should have none status
    const bob = result.roster?.[0].members.find((m) => m.name === "Bob");
    expect(bob?.quota.status).toBe("none");
  });

  it("returns error when database query fails", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: null, error: { message: "Database error" } })),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result).toEqual({ error: "Database error" });
  });

  it("handles members without shelter assignments (null shelter)", async () => {
    const _year = new Date().getFullYear();
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Charlie",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [],
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toBeDefined();
    expect(result.roster).toHaveLength(1);
    expect(result.roster?.[0].shelterId).toBeNull();
    expect(result.roster?.[0].shelterName).toBeNull();
    expect(result.roster?.[0].members).toHaveLength(1);
    expect(result.roster?.[0].members[0].name).toBe("Charlie");
  });

  it("sorts named shelters before null shelter", async () => {
    const _year = new Date().getFullYear();
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Unassigned User",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [],
          shift_signups: [],
        },
        {
          id: "user-2",
          name: "Beta User",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-2",
                name: "Shelter Beta",
              },
            },
          ],
          shift_signups: [],
        },
        {
          id: "user-3",
          name: "Alpha User",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toHaveLength(3);
    // Named shelters first, alphabetically, then null shelter last
    expect(result.roster?.[0].shelterName).toBe("Shelter Alpha");
    expect(result.roster?.[1].shelterName).toBe("Shelter Beta");
    expect(result.roster?.[2].shelterId).toBeNull();
  });

  it("handles empty member list", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toEqual([]);
  });

  it("counts quota for the bound year, not the clock year", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
    try {
      const mockProfilesSelect = vi.fn().mockResolvedValue({
        data: [
          {
            id: "user-1",
            name: "Next Year",
            arrival_date: null,
            departure_date: null,
            shelter_assignment: [],
            shift_signups: [
              { status: "confirmed", shift: { year: 2027, shift_type: { name: "Waffle Service" } } },
              { status: "confirmed", shift: { year: 2026, shift_type: { name: "Dinner Prep" } } },
            ],
          },
        ],
        error: null,
      });
      const eqSpy = vi.fn(() => ({ in: vi.fn(() => mockProfilesSelect()) }));
      const { createClient } = await import("@/lib/supabase/server");
      (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        from: vi.fn(() => ({ select: vi.fn(() => ({ eq: eqSpy })) })),
      });

      const { fetchRosterWithQuotas } = await import("./actions");
      const result = await fetchRosterWithQuotas(2027);

      const member = result.roster?.[0].members[0];
      expect(member?.quota.waffleCount).toBe(1);
      expect(member?.quota.dinnerCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters shift signups by the bound year and confirmed status for quota", async () => {
    const year = 2025;
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Mixed Signups",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [],
          shift_signups: [
            {
              status: "confirmed",
              shift: { year, shift_type: { name: "Waffle Service" } },
            },
            {
              status: "cancelled",
              shift: { year, shift_type: { name: "Dinner Prep" } },
            },
            {
              status: "confirmed",
              shift: { year: year - 1, shift_type: { name: "Dinner Prep" } },
            },
          ],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    const member = result.roster?.[0].members[0];
    assert(member);
    // Only the current year confirmed waffle signup counts
    expect(member.quota.waffleComplete).toBe(true);
    expect(member.quota.waffleCount).toBe(1);
    // Dinner cancelled this year + confirmed last year = neither counts
    expect(member.quota.dinnerComplete).toBe(false);
    expect(member.quota.dinnerCount).toBe(0);
    expect(member.quota.status).toBe("incomplete");
  });

  it("handles shelter_assignment as a single object (not array)", async () => {
    const _year = new Date().getFullYear();
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Single Assignment",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: {
            shelter: {
              id: "shelter-1",
              name: "Shelter One",
            },
          },
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toHaveLength(1);
    expect(result.roster?.[0].shelterId).toBe("shelter-1");
  });

  it("sorts named shelters alphabetically", async () => {
    const _year = new Date().getFullYear();
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Alice",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-2",
                name: "Shelter Beta",
              },
            },
          ],
          shift_signups: [],
        },
        {
          id: "user-2",
          name: "Bob",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    expect(result.roster).toHaveLength(2);
    // Alphabetical: Alpha before Beta
    expect(result.roster?.[0].shelterName).toBe("Shelter Alpha");
    expect(result.roster?.[1].shelterName).toBe("Shelter Beta");
  });

  it("sorts members within a shelter alphabetically by name", async () => {
    const _year = new Date().getFullYear();
    const mockProfilesSelect = vi.fn().mockResolvedValue({
      data: [
        {
          id: "user-1",
          name: "Zara",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [],
        },
        {
          id: "user-2",
          name: "Anna",
          arrival_date: null,
          departure_date: null,
          shelter_assignment: [
            {
              shelter: {
                id: "shelter-1",
                name: "Shelter Alpha",
              },
            },
          ],
          shift_signups: [],
        },
      ],
      error: null,
    });

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => mockProfilesSelect()),
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    const members = result.roster?.[0].members;
    assert(members);
    expect(members[0].name).toBe("Anna");
    expect(members[1].name).toBe("Zara");
  });
});

describe("getAvailableSheltersForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns database errors from the shelter query", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: null, error: { message: "Shelter query failed" } })),
          })),
        })),
      })),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-27");

    expect(result).toEqual({ error: "Shelter query failed" });
  });

  it("returns no shelters when there are no active occupants", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    const campYearQuery = vi.fn();

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "shelter-empty",
                        name: "Empty Shelter",
                        shelter_type: "tent",
                        shelter_assignments: [],
                      },
                      {
                        id: "shelter-inactive",
                        name: "Inactive Shelter",
                        shelter_type: "rv",
                        shelter_assignments: [
                          {
                            user_id: null,
                            profile: { id: "inactive-user", name: "Inactive Camper", status: "inactive" },
                          },
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          campYearQuery();
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-27");

    expect(result).toEqual({ shelters: [] });
    expect(campYearQuery).not.toHaveBeenCalled();
  });

  it("maps active occupants, travel availability, and fallback display names", async () => {
    const { createClient } = await import("@/lib/supabase/server");

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "shelter-alpha",
                        name: "Alpha",
                        shelter_type: "rv",
                        shelter_assignments: [
                          { user_id: "user-1", profile: { id: "user-1", name: "Alice", status: "active" } },
                          { user_id: "user-2", profile: { id: "user-2", name: null, status: "active" } },
                          { user_id: "user-3", profile: { id: "user-3", name: "Inactive", status: "inactive" } },
                        ],
                      },
                      {
                        id: "shelter-unnamed",
                        name: null,
                        shelter_type: "tent",
                        shelter_assignments: [
                          { user_id: "user-4", profile: { id: "user-4", name: "Drew", status: "active" } },
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      { user_id: "user-1", arrival_date: "2025-08-24", departure_date: "2025-09-02" },
                      { user_id: "user-2", arrival_date: "2025-08-28", departure_date: "2025-09-02" },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-27");

    expect(result.error).toBeUndefined();
    expect(result.shelters).toHaveLength(2);
    expect(result.shelters?.[0]).toMatchObject({
      id: "shelter-alpha",
      name: "Alpha",
      shelter_type: "rv",
      allAvailable: false,
      availableCount: 1,
    });
    expect(result.shelters?.[0].members).toEqual([
      { id: "user-1", name: "Alice", available: true, reason: undefined },
      {
        id: "user-2",
        name: "Unknown",
        available: false,
        reason: "Member arrives after this shift date",
      },
    ]);
    expect(result.shelters?.[1]).toMatchObject({
      id: "shelter-unnamed",
      name: "Unnamed Shelter",
      allAvailable: true,
      availableCount: 1,
    });
  });
});

describe("assignShelterToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns database errors from the shelter assignment lookup", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ data: null, error: { message: "Assignments failed" } })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Assignments failed");
  });

  it("returns validation errors when a shelter has no active occupants", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [
                    { user_id: "inactive-user", profile: { id: "inactive-user", status: "inactive" } },
                    { user_id: "missing-profile", profile: null },
                  ],
                  error: null,
                }),
              ),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No active members in this shelter");
  });

  it("returns not found when the target shift is missing", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [{ user_id: "user-1", profile: { id: "user-1", status: "active" } }],
                  error: null,
                }),
              ),
            })),
          };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: null, error: null }),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shift not found");
  });

  it("blocks group assignment when any active occupant is unavailable", async () => {
    const insertSignup = vi.fn();
    const { createClient } = await import("@/lib/supabase/server");

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [
                    { user_id: "user-1", profile: { id: "user-1", status: "active" } },
                    { user_id: "user-2", profile: { id: "user-2", status: "active" } },
                  ],
                  error: null,
                }),
              ),
            })),
          };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { shift_date: "2025-08-27" }, error: null }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      { user_id: "user-1", arrival_date: "2025-08-25", departure_date: "2025-09-01" },
                      { user_id: "user-2", arrival_date: "2025-08-28", departure_date: "2025-09-01" },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return { insert: insertSignup };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("1 of 2 shelter members unavailable for this date");
    expect(insertSignup).not.toHaveBeenCalled();
  });

  it("force assigns active occupants, skips existing signups, and records force metadata", async () => {
    const insertSignup = vi.fn().mockResolvedValue({ error: null });
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: { id: "existing-signup" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const { createClient } = await import("@/lib/supabase/server");

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [
                    { user_id: "user-1", profile: { id: "user-1", status: "active" } },
                    { user_id: "user-2", profile: { id: "user-2", status: "active" } },
                  ],
                  error: null,
                }),
              ),
            })),
          };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { shift_date: "2025-08-27" }, error: null }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      { user_id: "user-1", arrival_date: "2025-08-28", departure_date: "2025-09-01" },
                      { user_id: "user-2", arrival_date: "2025-08-28", departure_date: "2025-09-01" },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({ maybeSingle })),
              })),
            })),
            insert: insertSignup,
          };
        }
        if (table === "profiles") {
          return createNoopTableMock();
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(insertSignup).toHaveBeenCalledTimes(1);
    expect(insertSignup).toHaveBeenCalledWith({
      shift_id: "shift-123",
      user_id: "user-2",
      signed_up_by_user_id: "admin-789",
      status: "confirmed",
      force_assigned: true,
    });
  });

  it("returns an error when inserting a shelter member signup fails", async () => {
    const insertSignup = vi.fn().mockResolvedValue({ error: { message: "duplicate signup" } });
    const { createClient } = await import("@/lib/supabase/server");

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [{ user_id: "user-1", profile: { id: "user-1", status: "active" } }],
                  error: null,
                }),
              ),
            })),
          };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({ data: { shift_date: "2025-08-27" }, error: null }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: [], error: null })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                })),
              })),
            })),
            insert: insertSignup,
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-123", "shelter-123");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to assign member: duplicate signup");
  });
});

describe("getShelterMatesForShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty when no signups exist for the shift", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: [], error: null })),
          })),
        })),
      })),
    });

    const { getShelterMatesForShift } = await import("./actions");
    const result = await getShelterMatesForShift("shift-123");

    expect(result).toEqual({ shelterMates: [], signedUpUserIds: [] });
  });

  it("returns empty shelterMates when signed-up users have no shelter assignments", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ user_id: "user-1" }],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              in: vi.fn(() =>
                Promise.resolve({
                  data: [],
                  error: null,
                }),
              ),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getShelterMatesForShift } = await import("./actions");
    const result = await getShelterMatesForShift("shift-123");

    expect(result).toEqual({ shelterMates: [], signedUpUserIds: ["user-1"] });
  });

  it("returns shelter mates for signed-up users", async () => {
    const { createClient } = await import("@/lib/supabase/server");

    let shelterAssignmentCallCount = 0;

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ user_id: "user-1" }],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          shelterAssignmentCallCount++;
          if (shelterAssignmentCallCount === 1) {
            return {
              select: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ shelter_id: "shelter-1" }],
                    error: null,
                  }),
                ),
              })),
            };
          }
          if (shelterAssignmentCallCount === 2) {
            return {
              select: vi.fn(() => ({
                in: vi.fn(() => ({
                  not: vi.fn(() =>
                    Promise.resolve({
                      data: [
                        {
                          user_id: "user-2",
                          shelter: { id: "shelter-1", name: "Alpha" },
                          profile: { id: "user-2", name: "Bob", email: "bob@test.com", status: "active" },
                        },
                      ],
                      error: null,
                    }),
                  ),
                })),
              })),
            };
          }
        }
        return createNoopTableMock();
      }),
    });

    const { getShelterMatesForShift } = await import("./actions");
    const result = await getShelterMatesForShift("shift-123");

    expect(result.signedUpUserIds).toEqual(["user-1"]);
    expect(result.shelterMates).toHaveLength(1);
    const bob = result.shelterMates.find((sm) => sm.user_id === "user-2");
    expect(bob).toBeDefined();
    expect(bob?.profile?.name).toBe("Bob");
    expect(bob?.shelter_name).toBe("Alpha");
  });

  it("filters out inactive members from shelter mates", async () => {
    const { createClient } = await import("@/lib/supabase/server");

    let shelterAssignmentCallCount = 0;

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ user_id: "user-1" }],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          shelterAssignmentCallCount++;
          if (shelterAssignmentCallCount === 1) {
            return {
              select: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ shelter_id: "shelter-1" }],
                    error: null,
                  }),
                ),
              })),
            };
          }
          if (shelterAssignmentCallCount === 2) {
            return {
              select: vi.fn(() => ({
                in: vi.fn(() => ({
                  not: vi.fn(() =>
                    Promise.resolve({
                      data: [
                        {
                          user_id: "user-2",
                          shelter: { id: "shelter-1", name: "Alpha" },
                          profile: { id: "user-2", name: "Inactive Bob", email: "bob@test.com", status: "inactive" },
                        },
                        {
                          user_id: "user-3",
                          shelter: { id: "shelter-1", name: "Alpha" },
                          profile: { id: "user-3", name: "Active Alice", email: "alice@test.com", status: "active" },
                        },
                      ],
                      error: null,
                    }),
                  ),
                })),
              })),
            };
          }
        }
        return createNoopTableMock();
      }),
    });

    const { getShelterMatesForShift } = await import("./actions");
    const result = await getShelterMatesForShift("shift-123");

    expect(result.signedUpUserIds).toEqual(["user-1"]);
    // Only Active Alice should be included, not Inactive Bob
    expect(result.shelterMates).toHaveLength(1);
    expect(result.shelterMates[0].profile?.name).toBe("Active Alice");
  });
});

// ── Remaining ?? / || branch coverage ────────────────────

describe("getAvailableMembersForShift — null data branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // L306, L318: (members || []) right side when members is null
  it("handles null members data from profiles query (no error)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableMembersForShift } = await import("./actions");
    const result = await getAvailableMembersForShift("2025-08-25");

    // null members → (null || []) → empty result
    expect(result).toEqual({ members: [] });
  });

  // L314: (campYears || []) right side + L323/324: dates?.arrival_date ?? null right side
  it("handles null campYears data and member without camp year entry", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ id: "u-1", name: "Alice", email: "alice@t.com", dietary_restrictions: null }],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null data + no error → (null || []) right side (L314)
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableMembersForShift } = await import("./actions");
    const result = await getAvailableMembersForShift("2025-08-25");

    // campYearMap is empty → dates undefined → dates?.arrival_date ?? null fires right side (L323/324)
    // null dates → no date constraints → Alice is available
    expect(result.members).toHaveLength(1);
    expect(result.members?.[0].arrival_date).toBeNull(); // dates?.arrival_date ?? null = null
    expect(result.members?.[0].departure_date).toBeNull(); // dates?.departure_date ?? null = null
  });
});

describe("getAvailableSheltersForShift — null data branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // L380: (s.shelter_assignments || []) right side, L402: same in transform
  // L381: if (a.user_id) false branch when user_id is null
  it("handles shelter with null shelter_assignments and assignment with null user_id", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "s-1",
                        name: "Null Assignments Shelter",
                        shelter_type: "tent",
                        shelter_assignments: null, // L380 right side, L402 right side
                      },
                      {
                        id: "s-2",
                        name: "Null UserID Shelter",
                        shelter_type: "rv",
                        shelter_assignments: [
                          { user_id: null, profile: null }, // L381 false branch
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-25");

    // Both shelters have no active occupants → filtered out by .filter(s => s.members.length > 0)
    expect(result.shelters).toEqual([]);
  });

  // L396: (campYears || []) right side when campYears is null
  it("handles null campYears data in getAvailableSheltersForShift", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "s-1",
                        name: "Shelter One",
                        shelter_type: "tent",
                        shelter_assignments: [
                          { user_id: "u-1", profile: { id: "u-1", name: "Alice", status: "active" } },
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null data + no error → (null || []) right side (L396)
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-25");

    // campYearMap empty → Alice has null dates → available (no date constraints)
    expect(result.shelters).toHaveLength(1);
    expect(result.shelters?.[0].members[0].available).toBe(true);
  });
});

describe("assignShelterToShift — null data branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // L463: (assignments || []).filter right side when assignments is null
  it("handles null assignments data (no error) — treats as no occupants", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => Promise.resolve({ data: null, error: null })), // null data, no error
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    const result = await assignShelterToShift("shift-1", "shelter-1");

    // null assignments → (null || []).filter → [] → no active occupants → error
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No active members");
  });

  // L486: (campYears || []) right side + L499/500: dates?.arrival_date ?? null right side
  it("handles null campYears data — member without camp year entry is treated as available", async () => {
    const mockMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockInsert = vi.fn(() => Promise.resolve({ error: null }));

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelter_assignments") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [{ user_id: "u-1", profile: { id: "u-1", status: "active" } }],
                  error: null,
                }),
              ),
            })),
          };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: { shift_date: "2025-08-25" }, error: null })),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null data + no error → (null || []) right side (L486)
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })),
              })),
            })),
            insert: mockInsert,
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignShelterToShift } = await import("./actions");
    // forceAssign=false → validation runs → null campYears → empty map → L499/500 fire
    // null dates → validateShiftAssignment returns valid → member is available
    const result = await assignShelterToShift("shift-1", "shelter-1");

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalledTimes(1);
  });
});

describe("getUnassignedMembers — null data branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // L570: (signups || []) right side + L592: (campYears || []) right side
  it("handles null signups data and null campYears data", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null signups data + no error → (null || []) right side (L570)
                eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [{ id: "u-1", name: "Alice", dietary_restrictions: null, shift_capabilities: null }],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null campYears data + no error → (null || []) right side (L592)
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const result = await getUnassignedMembers();

    // null signups → assignedUserIds empty → all members are "unassigned"
    // null campYears → campYearMap empty → null travel dates
    expect(result.error).toBeUndefined();
    expect(result.members).toHaveLength(1);
    expect(result.members?.[0].arrival_date).toBeNull();
  });

  // L584, L596: (members || []) right side when members is null (no error)
  it("handles null members data from profiles query (no error)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => Promise.resolve({ data: [], error: null })),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                // null members data + no error → (null || []) for L584 and L596
                in: vi.fn(() => Promise.resolve({ data: null, error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const result = await getUnassignedMembers();

    // null members + no error → (null || []) → empty unassigned list
    expect(result.error).toBeUndefined();
    expect(result.members).toHaveLength(0);
  });
});

// =============================================================================
// BRANCH COVERAGE — notifyMemberOfShiftAssignment (via assignUserToShift)
// Branches: 0 side 1 (guard FALSE), 2 (shift_type name), 3 (start_time), 4 (end_time), 5 (profile.name)
// =============================================================================

// Hoist a global mock so dispatchAdminNotification never throws and is overridable per-test.
vi.mock("@/lib/notifications/dispatcher", () => ({
  dispatchAdminNotification: vi.fn().mockResolvedValue({ succeeded: 0, failed: 0, total: 0 }),
}));

// Global mock for ./utils so validateShiftAssignment can be overridden per-test (branch 20).
vi.mock("./utils", async () => {
  const real = await vi.importActual<typeof import("./utils")>("./utils");
  return {
    ...real,
    validateShiftAssignment: vi.fn(real.validateShiftAssignment),
  };
});

describe("assignUserToShift — notifyMemberOfShiftAssignment branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch 0 side 1: `if (!shift || !profile?.email)` is FALSE → continues into notification body.
  // Branch 2 side 0: shift_type.name is set (left side of ?? wins).
  // Branches 3 side 0, 4 side 0, 5 side 0: start_time, end_time, profile.name all set.
  it("continues past guard when shift and profile.email are both valid (branch 0 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return { insert: vi.fn().mockResolvedValue({ error: null }) };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    shift_date: "2025-08-25",
                    start_time: "09:00:00",
                    end_time: "12:00:00",
                    shift_type: { name: "Waffle Service" }, // branch 2 side 0
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "profiles") {
          // getProfileById fetches profile with name + email
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: "user-456", name: "Alice Smith", email: "alice@test.com" }, // branch 5 side 0
                  error: null,
                }),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456", { forceAssign: true });

    expect(result.success).toBe(true);
  });

  // Branch 2 side 1: shift_type is null → uses "Shift".
  // Branch 3 side 1: start_time is null → uses "09:00".
  // Branch 4 side 1: end_time is null → uses "12:00".
  // Branch 5 side 1: profile.name is null → uses "there".
  it("uses fallback strings when shift_type, start_time, end_time, profile.name are null", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return { insert: vi.fn().mockResolvedValue({ error: null }) };
        }
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: {
                    shift_date: "2025-08-25",
                    start_time: null, // branch 3 side 1 → "09:00"
                    end_time: null, // branch 4 side 1 → "12:00"
                    shift_type: null, // branch 2 side 1 → "Shift"
                  },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { id: "user-456", name: null, email: "alice@test.com" }, // branch 5 side 1 → "there"
                  error: null,
                }),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456", { forceAssign: true });

    // Action succeeds; notification fires-and-forgets using all fallback values.
    expect(result.success).toBe(true);
  });
});

// =============================================================================
// BRANCH COVERAGE — validation.error ?? "Member unavailable for this date" (branch 20)
// =============================================================================

describe("assignUserToShift — validation.error null fallback (branch 20)", () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses "Member unavailable for this date" when validation returns { valid: false } with no error field', async () => {
    // Override validateShiftAssignment to return { valid: false } without an error property.
    const { validateShiftAssignment } = await import("./utils");
    // The type always carries `error` when invalid; this models a runtime value without it.
    const invalidWithoutError = { valid: false } as unknown as ReturnType<typeof validateShiftAssignment>;
    vi.mocked(validateShiftAssignment).mockReturnValueOnce(invalidWithoutError); // no .error field → ?? right side

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                single: vi.fn().mockResolvedValue({
                  data: { shift_date: "2025-08-27" },
                  error: null,
                }),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { arrival_date: "2025-08-25", departure_date: "2025-09-01" },
                    error: null,
                  }),
                })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { assignUserToShift: assignAction } = await import("./actions");
    const result = await assignAction("shift-123", "user-456"); // no forceAssign → validation runs

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Member unavailable for this date");
  });
});

// =============================================================================
// BRANCH COVERAGE — getAvailableSheltersForShift null shelters (branches 30, 35)
// =============================================================================

describe("getAvailableSheltersForShift — null shelters from query (branches 30, 35)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null shelters data with no error (branches 30, 35 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shelters") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                order: vi.fn(() => Promise.resolve({ data: null, error: null })), // null data, no error
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getAvailableSheltersForShift } = await import("./actions");
    const result = await getAvailableSheltersForShift("2025-08-25");

    // null shelters → (shelters || []) fires right side → no iterations → empty result
    expect(result.error).toBeUndefined();
    expect(result.shelters).toEqual([]);
  });
});

// =============================================================================
// BRANCH COVERAGE — getShelterMatesForShift shelter.name null (branch 68)
// =============================================================================

describe("getShelterMatesForShift — shelter.name null (branch 68)", () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses "Unknown" as shelter_name when shelter.name is null (branch 68 side 1)', async () => {
    const { createClient } = await import("@/lib/supabase/server");
    let shelterAssignmentCallCount = 0;

    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: [{ user_id: "user-1" }], error: null })),
              })),
            })),
          };
        }
        if (table === "shelter_assignments") {
          shelterAssignmentCallCount++;
          if (shelterAssignmentCallCount === 1) {
            // First call: find shelter IDs for user-1
            return {
              select: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: [{ shelter_id: "shelter-1" }], error: null })),
              })),
            };
          }
          // Second call: fetch shelter mates (with null shelter name)
          return {
            select: vi.fn(() => ({
              in: vi.fn(() => ({
                not: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        user_id: "user-2",
                        shelter: { id: "shelter-1", name: null }, // branch 68 side 1: null || "Unknown"
                        profile: { id: "user-2", name: "Bob", email: "bob@test.com", status: "active" },
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { getShelterMatesForShift } = await import("./actions");
    const result = await getShelterMatesForShift("shift-123");

    const bob = result.shelterMates.find((sm) => sm.user_id === "user-2");
    expect(bob?.shelter_name).toBe("Unknown"); // null || "Unknown" right side taken
  });
});

// =============================================================================
// BRANCH COVERAGE — clearShiftsForDate: deleteShift returns failure (branch 74)
// =============================================================================

describe("clearShiftsForDate — deleteShift fails (branch 74)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not count failed deleteShift calls in deletedCount (branch 74 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");

    // First createClient call: clearShiftsForDate fetches shifts for the date
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => Promise.resolve({ data: [{ id: "shift-fail" }], error: null })),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    // Second createClient call: deleteShift internally — delete signups succeeds but shifts delete fails
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shift_signups") {
          return {
            delete: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ error: null }),
            })),
          };
        }
        if (table === "shifts") {
          return {
            delete: vi.fn(() => ({
              eq: vi.fn().mockResolvedValue({ error: { message: "Cannot delete published shift" } }),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { clearShiftsForDate } = await import("./actions");
    const result = await clearShiftsForDate("2025-08-25");

    // outer action still succeeds (deleteShift failure is not re-thrown by clearShiftsForDate)
    expect(result.success).toBe(true);
    // deleteShift returned { success: false } → if (result.success) not taken → deletedCount stays 0
    if (result.success) expect(result.data.deletedCount).toBe(0);
  });
});

// =============================================================================
// BRANCH COVERAGE — publishShiftAssignments null field fallbacks (branches 84, 85, 86, 89)
// =============================================================================

describe("publishShiftAssignments — null shift_type, start_time, end_time, profile.name (branches 84–89)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses fallback strings for null shift fields and null member name", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [
                    {
                      id: "shift-1",
                      shift_date: "2025-08-25",
                      start_time: null, // branch 85 side 1 → "09:00"
                      end_time: null, // branch 86 side 1 → "12:00"
                      shift_type: null, // branch 84 side 1 → "Unknown"
                      shift_signups: [
                        {
                          user_id: "user-1",
                          status: "confirmed",
                          role: null, // role: undefined
                          profile: { name: null, email: "alice@test.com" }, // branch 89 side 1 → "Camper"
                        },
                      ],
                    },
                  ],
                  error: null,
                }),
              ),
            })),
            update: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { publishShiftAssignments } = await import("./actions");
    const result = await publishShiftAssignments(2025);

    // dispatchAdminNotification globally mocked → returns { succeeded: 0, failed: 0, total: 0 }
    expect(result.success).toBe(true);
  });
});

// =============================================================================
// BRANCH COVERAGE — publishShiftAssignments bulkResult null (branch 93)
// =============================================================================

describe("publishShiftAssignments — bulkResult null (branch 93)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("throws error when dispatchAdminNotification returns null (branch 93 side 0)", async () => {
    // Make dispatchAdminNotification return null for this one call.
    const { dispatchAdminNotification } = await import("@/lib/notifications/dispatcher");
    vi.mocked(dispatchAdminNotification).mockResolvedValueOnce(null as never);

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "shifts") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: [
                    {
                      id: "shift-1",
                      shift_date: "2025-08-25",
                      start_time: "09:00",
                      end_time: "12:00",
                      shift_type: { name: "Waffle Service" },
                      shift_signups: [
                        {
                          user_id: "user-1",
                          status: "confirmed",
                          role: null,
                          profile: { name: "Alice", email: "alice@test.com" },
                        },
                      ],
                    },
                  ],
                  error: null,
                }),
              ),
            })),
            update: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { publishShiftAssignments } = await import("./actions");
    const result = await publishShiftAssignments(2025);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Shift publish notification dispatch returned no result");
  });
});

// =============================================================================
// BRANCH COVERAGE — fetchRosterWithQuotas null fallbacks (branches 95–113)
// =============================================================================

describe("fetchRosterWithQuotas — null members data (branches 95, 98)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null members from profiles query (branches 95, 98 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn(() => Promise.resolve({ data: null, error: null })), // null data, no error
          })),
        })),
      })),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    // null members → (members || []) fires → memberIds = [] → campYears skipped → roster = []
    expect(result.error).toBeUndefined();
    expect(result.roster).toEqual([]);
  });
});

describe("fetchRosterWithQuotas — null campYears (branch 97)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null campYears when query runs (branch 97 side 1)", async () => {
    const year = new Date().getFullYear();

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "user-1",
                        name: "Alice",
                        shelter_assignment: [],
                        shift_signups: [
                          { status: "confirmed", shift: { year, shift_type: { name: "Waffle Service" } } },
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() => Promise.resolve({ data: null, error: null })), // branch 97 side 1
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    // campYears null → (null || []) → campYearMap empty → Alice has null travel dates
    const alice = result.roster?.[0].members[0];
    expect(alice?.arrival_date).toBeNull();
  });
});

describe("fetchRosterWithQuotas — null shift_signups and null member.name (branches 103, 105, 106)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("handles null shift_signups and null member.name (branches 103, 106 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "user-1",
                        name: null, // branch 106 side 1 → "Unknown"
                        shelter_assignment: [],
                        shift_signups: null, // branch 103 side 1 → []
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    const member = result.roster?.[0].members[0];
    expect(member?.name).toBe("Unknown"); // null || "Unknown"
    expect(member?.quota.status).toBe("none"); // no signups
  });

  it("uses empty string when shift_type name is null inside quota calculation (branch 105 side 1)", async () => {
    const year = new Date().getFullYear();

    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "user-1",
                        name: "Alice",
                        shelter_assignment: [],
                        shift_signups: [
                          {
                            status: "confirmed",
                            shift: { year, shift_type: null }, // branch 105 side 1: null?.name → undefined → || "" → ""
                          },
                        ],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    const member = result.roster?.[0].members[0];
    expect(member).toBeDefined();
    // shift_type null → shift_type_name = "" → not "Waffle Service" or "Dinner Prep" → quota "none"
    expect(member?.quota.status).toBe("none");
  });
});

describe("fetchRosterWithQuotas — sort comparator null paths (branches 110, 112, 113)", () => {
  beforeEach(() => vi.clearAllMocks());

  // Branch 110 side 0: `if (a[0] === null) return 1` fires (null-keyed shelter appears as 'a')
  it("sorts null-shelter entry to the end — branch 110 side 0 (a[0] === null is TRUE)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "user-1",
                        name: "Bob",
                        shelter_assignment: [{ shelter: { id: "s-1", name: "Alpha" } }],
                        shift_signups: [],
                      },
                      {
                        id: "user-2",
                        name: "Charlie",
                        shelter_assignment: [], // no shelter → shelterId = null
                        shift_signups: [],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    // Named shelter "Alpha" first, null shelter last (branch 110 side 0 fires for the null entry)
    expect(result.roster?.[0].shelterName).toBe("Alpha");
    expect(result.roster?.[1].shelterId).toBeNull();
  });

  // Branches 112 side 1 and 113 side 1: `(a[1].shelterName || "")` and `(b[1].shelterName || "")` both null
  // Two shelters with non-null IDs but null names — the localeCompare branch fires with "" fallback
  it("uses empty string fallback for null shelterName in localeCompare (branches 112, 113 side 1)", async () => {
    const { createClient } = await import("@/lib/supabase/server");
    (createClient as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      from: vi.fn((table: string) => {
        if (table === "profiles") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                in: vi.fn(() =>
                  Promise.resolve({
                    data: [
                      {
                        id: "user-1",
                        name: "Alice",
                        shelter_assignment: [{ shelter: { id: "s-1", name: null } }], // shelterName = null
                        shift_signups: [],
                      },
                      {
                        id: "user-2",
                        name: "Bob",
                        shelter_assignment: [{ shelter: { id: "s-2", name: null } }], // shelterName = null
                        shift_signups: [],
                      },
                    ],
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }
        return createNoopTableMock();
      }),
    });

    const { fetchRosterWithQuotas } = await import("./actions");
    const result = await fetchRosterWithQuotas(2025);

    expect(result.error).toBeUndefined();
    // Two shelters both with null names — sort uses "" || "" (branches 112, 113 side 1 taken)
    expect(result.roster).toHaveLength(2);
    expect(result.roster?.[0].shelterName).toBeNull();
    expect(result.roster?.[1].shelterName).toBeNull();
  });
});
