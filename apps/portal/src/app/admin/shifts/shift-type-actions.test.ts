import { beforeEach, describe, expect, it, vi } from "vitest";

import { mocks, resetMockDefaults } from "./shift-actions.test-harness";
import { createShiftType, deleteShiftType, updateShiftType } from "./shift-type-actions";

describe("shift type gate (decision 6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
  });

  it("refuses every shift type write when the planner gate refuses, before touching the database", async () => {
    mocks.requireShiftOperator.mockRejectedValue(new Error("Operations role required"));
    const formData = new FormData();
    formData.set("name", "Service Shift");
    formData.set("duration_hours", "3");

    const results = [
      await createShiftType(formData),
      await updateShiftType("type-1", { name: "Renamed" }),
      await deleteShiftType("type-1"),
    ];

    for (const result of results) expect(result).toMatchObject({ success: false });
    expect(mocks.requireShiftOperator).toHaveBeenCalledTimes(3);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.mockUpdateSet).not.toHaveBeenCalled();
    expect(mocks.mockDeleteFn).not.toHaveBeenCalled();
  });
});

describe("createShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
  });

  it("creates a shift type successfully", async () => {
    const formData = new FormData();
    formData.set("name", "Service Shift");
    formData.set("description", "Making waffles for the camp");
    formData.set("duration_hours", "3");

    const result = await createShiftType(formData);

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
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

    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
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

    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("stores service_id when the form includes a service from this org", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ id: "svc-1" }]);
    const formData = new FormData();
    formData.set("name", "Prep");
    formData.set("description", "Kitchen prep");
    formData.set("duration_hours", "2");
    formData.set("service_id", "svc-1");

    const result = await createShiftType(formData);

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Prep",
        serviceId: "svc-1",
        orgId: "org-1",
      }),
    );
  });

  it("rejects a service_id that does not belong to this org", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    const formData = new FormData();
    formData.set("name", "Prep");
    formData.set("description", "Kitchen prep");
    formData.set("duration_hours", "2");
    formData.set("service_id", "svc-other-org");

    const result = await createShiftType(formData);

    expect(result.success).toBe(false);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("updateShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shift type name", async () => {
    const result = await updateShiftType("type-123", { name: "New Name" });

    expect(result.success).toBe(true);
    expect(mocks.mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ name: "New Name" }));
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });
});

describe("deleteShiftType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes shift type when no shifts use it", async () => {
    // Count query returns 0
    mocks.mockSelectWhere.mockResolvedValueOnce([{ count: 0 }]);

    const result = await deleteShiftType("type-123");

    expect(result.success).toBe(true);
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("blocks deletion when shifts use the type", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ count: 5 }]);

    const result = await deleteShiftType("type-in-use");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Cannot delete: 5 shift(s) use this type");
  });
});

describe("updateShiftType – partial update branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates only description when only description provided", async () => {
    const result = await updateShiftType("type-1", { description: "New desc" });

    expect(result.success).toBe(true);
    expect(mocks.mockUpdateSet).toHaveBeenCalledWith({ description: "New desc" });
  });

  it("updates only duration_hours when only duration_hours provided", async () => {
    const result = await updateShiftType("type-1", { duration_hours: 2.5 });

    expect(result.success).toBe(true);
    expect(mocks.mockUpdateSet).toHaveBeenCalledWith({ durationHours: "2.5" });
  });

  it("updates all fields when all provided", async () => {
    const result = await updateShiftType("type-1", {
      name: "Updated",
      description: "Updated desc",
      duration_hours: 4,
    });

    expect(result.success).toBe(true);
    expect(mocks.mockUpdateSet).toHaveBeenCalledWith({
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

describe("deleteShiftType – count edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
  });

  it("handles count result being undefined/null", async () => {
    // Count query returns a row without `count` so usageCount[0]?.count is nullish
    mocks.mockSelectWhere.mockResolvedValueOnce([{}]);

    const result = await deleteShiftType("type-123");

    expect(result.success).toBe(true);
  });

  it("handles empty count result array", async () => {
    // Count query returns empty array
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await deleteShiftType("type-123");

    // usageCount[0]?.count > 0 → undefined > 0 → false → proceeds with delete
    expect(result.success).toBe(true);
  });
});
