import { beforeEach, describe, expect, it, vi } from "vitest";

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
    formData.set("name", "Service Shift");
    formData.set("description", "Making waffles for the camp");
    formData.set("duration_hours", "3");

    const result = await createShiftType(formData);

    expect(result).toEqual({ success: true });
    expect(mockInsert).toHaveBeenCalledWith({
      name: "Service Shift",
      description: "Making waffles for the camp",
      duration_hours: 3,
      quota_category: null,
      service_id: null,
    });
  });

  it("returns error when insert fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "Duplicate name" } });

    const formData = new FormData();
    formData.set("name", "Existing Type");
    formData.set("description", "Description");
    formData.set("duration_hours", "2");

    const result = await createShiftType(formData);

    expect(result).toEqual({ error: "Duplicate name" });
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

    expect(result).toEqual({ success: true });
    expect(mockInsert).toHaveBeenCalledWith({
      shift_type_id: "type-123",
      shift_date: "2025-08-25",
      start_time: "09:00",
      end_time: "12:00",
      max_slots: 6,
      notes: "Breakfast service",
      year: new Date().getFullYear(),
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

    expect(result).toEqual({ error: "Invalid shift_type_id" });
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

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        year: new Date().getFullYear(),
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

    expect(result).toEqual({ success: true });
    expect(mockInsert).toHaveBeenCalledWith([
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-25",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: new Date().getFullYear(),
      },
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-26",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: new Date().getFullYear(),
      },
      {
        shift_type_id: "type-123",
        shift_date: "2025-08-27",
        start_time: "09:00",
        end_time: "12:00",
        max_slots: 6,
        year: new Date().getFullYear(),
      },
    ]);
  });

  it("returns error when bulk insert fails", async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: "Bulk insert failed" } });

    const result = await bulkCreateShifts("type-123", ["2025-08-25"], "09:00", "12:00", 6);

    expect(result).toEqual({ error: "Bulk insert failed" });
  });

  it("handles empty dates array", async () => {
    const result = await bulkCreateShifts("type-123", [], "09:00", "12:00", 6);

    expect(result).toEqual({ success: true });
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

    expect(result).toEqual({ success: true });
    // Should delete signups first (eq called with "shift_id"), then the shift (eq called with "id")
    expect(mockDelete).toHaveBeenCalledWith("id", "shift-123");
  });

  it("returns error when delete fails", async () => {
    mockDelete.mockResolvedValueOnce({ error: null }); // First call for signups
    mockDelete.mockResolvedValueOnce({ error: { message: "Shift not found" } });

    const result = await deleteShift("nonexistent-shift");

    expect(result).toEqual({ error: "Shift not found" });
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates shift max_slots", async () => {
    const result = await updateShift("shift-123", { max_slots: 10 });

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith("id", "shift-123");
  });

  it("updates shift with multiple fields", async () => {
    const result = await updateShift("shift-123", {
      max_slots: 15,
      notes: "Updated notes",
      start_time: "10:00",
      end_time: "14:00",
    });

    expect(result).toEqual({ success: true });
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Shift not found" } });

    const result = await updateShift("nonexistent", { max_slots: 5 });

    expect(result).toEqual({ error: "Shift not found" });
  });
});

describe("updateShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates shift type name", async () => {
    const result = await updateShiftType("type-123", { name: "New Name" });

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith("id", "type-123");
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Not found" } });

    const result = await updateShiftType("bad-id", { name: "X" });

    expect(result).toEqual({ error: "Not found" });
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

    expect(result).toEqual({ success: true });
  });

  it("blocks deletion when shifts use the type", async () => {
    mockSelect.mockReturnValue({ eq: vi.fn().mockResolvedValue({ count: 5 }) });

    const result = await deleteShiftType("type-in-use");

    expect(result).toEqual({ error: "Cannot delete: 5 shift(s) use this type. Delete those shifts first." });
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
    const result = await assignUserToShift("shift-123", "user-456", "admin-789", { forceAssign: true });

    expect(result).toEqual({ success: true });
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

    const result = await assignUserToShift("shift-123", "user-456", "admin-789", { forceAssign: true });

    expect(result).toEqual({ error: "User already assigned" });
  });

  it("sets status to confirmed for admin assignments", async () => {
    await assignUserToShift("shift-123", "user-456", "admin-789", { forceAssign: true });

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

    expect(result).toEqual({ success: true });
    expect(mockDelete).toHaveBeenCalledWith("id", "signup-123");
  });

  it("returns error when removal fails", async () => {
    mockDelete.mockResolvedValueOnce({ error: { message: "Signup not found" } });

    const result = await removeShiftSignup("nonexistent-signup");

    expect(result).toEqual({ error: "Signup not found" });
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

describe("updateSignupRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockResolvedValue({ error: null });
  });

  it("updates signup role to lead", async () => {
    const result = await updateSignupRole("signup-123", "lead");

    expect(result).toEqual({ success: true });
  });

  it("updates signup role to grill_master", async () => {
    const result = await updateSignupRole("signup-123", "grill_master");

    expect(result).toEqual({ success: true });
  });

  it("updates signup role to volunteer", async () => {
    const result = await updateSignupRole("signup-123", "volunteer");

    expect(result).toEqual({ success: true });
  });

  it("updates signup role to camp role (water)", async () => {
    const result = await updateSignupRole("signup-123", "water");

    expect(result).toEqual({ success: true });
  });

  it("updates signup role to camp role (pump_trucks)", async () => {
    const result = await updateSignupRole("signup-123", "pump_trucks");

    expect(result).toEqual({ success: true });
  });

  it("returns error when update fails", async () => {
    mockUpdate.mockResolvedValue({ error: { message: "Update failed" } });

    const result = await updateSignupRole("signup-123", "lead");

    expect(result).toEqual({ error: "Update failed" });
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
    expect(result.deletedCount).toBe(2);
  });

  it("returns zero count when no shifts on date", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });

    const result = await clearShiftsForDate("2025-08-28");

    expect(result).toEqual({ success: true, deletedCount: 0 });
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

    expect(result).toEqual({ success: true, copiedCount: 1 });
    expect(mockInsert).toHaveBeenCalled();
  });

  it("returns error when no shifts on source date", async () => {
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });

    const result = await copyShiftDay("2025-08-28", "2025-08-29");

    expect(result).toEqual({ error: "No shifts found on source date" });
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

    expect(result).toEqual({ error: "Insert failed" });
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
          shift_type: { name: "Service Shift" },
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

    const result = await publishShiftAssignments();

    expect(result.success).toBe(true);
    expect(result.notificationsSent).toBeGreaterThanOrEqual(0);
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

    const result = await publishShiftAssignments();

    expect(result).toEqual({ error: "No confirmed shift assignments to notify" });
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

    const result = await publishShiftAssignments();

    expect(result).toEqual({ error: "Database error" });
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
    const result = await assignAction("shift-123", "user-456", "admin-789");

    expect(result).toEqual({
      error: "Member arrives after this shift date",
      conflictType: "availability",
    });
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
    const result = await assignAction("shift-123", "user-456", "admin-789");

    expect(result).toEqual({
      error: "Member departs before this shift date",
      conflictType: "availability",
    });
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
    const result = await assignAction("shift-123", "user-456", "admin-789");

    expect(result).toEqual({ success: true });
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
    const result = await assignAction("shift-123", "user-456", "admin-789");

    // Should proceed without validation error because shift is null
    expect(result).toEqual({ success: true });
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
          shift_type: { name: "Service Shift" },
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
    const result = await publishShiftAssignments();

    expect(result).toEqual({ error: "No confirmed shift assignments to notify" });
  });

  it("groups multiple shifts for the same member", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Service Shift" },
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
    const result = await publishShiftAssignments();

    expect(result.success).toBe(true);
    // Should have exactly 1 member (Alice) with 2 shifts grouped together
    expect(result.totalMembers).toBe(1);
  });

  it("returns error when signups are confirmed but have no email", async () => {
    const mockSelectShifts = vi.fn().mockResolvedValue({
      data: [
        {
          id: "shift-1",
          shift_date: "2025-08-25",
          start_time: "09:00",
          end_time: "12:00",
          shift_type: { name: "Service Shift" },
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
    const result = await publishShiftAssignments();

    expect(result).toEqual({ error: "No confirmed shift assignments to notify" });
  });
});

describe("fetchRosterWithQuotas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns roster grouped by shelter", async () => {
    const year = new Date().getFullYear();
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
              shift: { year, shift_type: { name: "Service Shift" } },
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
    const result = await fetchRosterWithQuotas();

    expect(result.error).toBeUndefined();
    expect(result.roster).toBeDefined();
    expect(result.roster).toHaveLength(1); // one shelter
    expect(result.roster?.[0].shelterId).toBe("shelter-1");
    expect(result.roster?.[0].shelterName).toBe("Shelter Alpha");
    expect(result.roster?.[0].members).toHaveLength(2);

    // Alice should have complete quota
    const alice = result.roster?.[0].members.find((m) => m.name === "Alice");
    expect(alice?.quota.status).toBe("complete");
    expect(alice?.quota.serviceComplete).toBe(true);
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
    const result = await fetchRosterWithQuotas();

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
    const result = await fetchRosterWithQuotas();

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
    const result = await fetchRosterWithQuotas();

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
    const result = await fetchRosterWithQuotas();

    expect(result.error).toBeUndefined();
    expect(result.roster).toEqual([]);
  });

  it("filters shift signups by current year and confirmed status for quota", async () => {
    const year = new Date().getFullYear();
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
              shift: { year, shift_type: { name: "Service Shift" } },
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
    const result = await fetchRosterWithQuotas();

    expect(result.error).toBeUndefined();
    const member = result.roster?.[0].members[0];
    // Only the current year confirmed waffle signup counts
    expect(member.quota.serviceComplete).toBe(true);
    expect(member.quota.serviceCount).toBe(1);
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
    const result = await fetchRosterWithQuotas();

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
    const result = await fetchRosterWithQuotas();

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
    const result = await fetchRosterWithQuotas();

    expect(result.error).toBeUndefined();
    const members = result.roster?.[0].members;
    expect(members[0].name).toBe("Anna");
    expect(members[1].name).toBe("Zara");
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
