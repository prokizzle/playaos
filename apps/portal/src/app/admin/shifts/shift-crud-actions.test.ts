import { beforeEach, describe, expect, it, vi } from "vitest";

import { mocks, resetMockDefaults, TOKEN } from "./shift-actions.test-harness";
import { bulkCreateShifts, createShift, deleteShift, updateShift } from "./shift-crud-actions";

describe("createShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
  });

  it("creates a shift successfully", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "Breakfast service");

    const result = await createShift(TOKEN, formData);

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledWith([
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
    ]);
  });

  it("stamps the rendered event and its year, never the server clock (ADR-132)", async () => {
    mocks.requireShiftScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2027, eventId: "event-a" },
    });
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2027-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");
    formData.set("notes", "");

    await createShift("event-a", formData);

    expect(mocks.requireShiftScope).toHaveBeenCalledWith("event-a");
    expect(mocks.mockInsertValues).toHaveBeenCalledWith([expect.objectContaining({ year: 2027, eventId: "event-a" })]);
  });

  it("stamps no event on the annual scope (decision 5)", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");

    await createShift(TOKEN, formData);

    expect(mocks.mockInsertValues).toHaveBeenCalledWith([expect.objectContaining({ year: 2025, eventId: null })]);
    expect(mocks.loadEventWindow, "the annual path has no event window").not.toHaveBeenCalled();
  });

  it("refuses a same-year date outside the event's window, checked in the insert's transaction", async () => {
    mocks.requireShiftScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2027, eventId: "event-a" },
    });
    // Main dates widened by setup/teardown phases.
    mocks.loadEventWindow.mockResolvedValue({ startDate: "2027-08-20", endDate: "2027-09-10" });
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2027-01-15");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");

    const result = await createShift("event-a", formData);

    expect(result).toMatchObject({
      success: false,
      error: "Shift date 2027-01-15 is outside this event's dates (2027-08-20 to 2027-09-10)",
    });
    expect(mocks.loadEventWindow).toHaveBeenCalledWith(expect.anything(), "org-1", "event-a");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("accepts a setup-phase date inside the event's window", async () => {
    mocks.requireShiftScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2027, eventId: "event-a" },
    });
    mocks.loadEventWindow.mockResolvedValue({ startDate: "2027-08-20", endDate: "2027-09-10" });
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2027-08-20");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");

    const result = await createShift("event-a", formData);

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledTimes(1);
  });

  it("refuses a date outside the scope's year", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2027-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "6");

    const result = await createShift(TOKEN, formData);

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("outside year 2025") });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects non-finite max_slots", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "not-a-number");

    const result = await createShift(TOKEN, formData);

    expect(result.success).toBe(false);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects max_slots below one", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "09:00");
    formData.set("end_time", "12:00");
    formData.set("max_slots", "0");

    const result = await createShift(TOKEN, formData);

    expect(result.success).toBe(false);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects shifts where end time is not after start time", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });
    const formData = new FormData();
    formData.set("shift_type_id", "type-123");
    formData.set("shift_date", "2025-08-25");
    formData.set("start_time", "12:00");
    formData.set("end_time", "09:00");
    formData.set("max_slots", "4");

    const result = await createShift(TOKEN, formData);

    expect(result.success).toBe(false);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("bulkCreateShifts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
  });

  it("creates multiple shifts for multiple dates", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const dates = ["2025-08-25", "2025-08-26", "2025-08-27"];

    const result = await bulkCreateShifts(TOKEN, "type-123", dates, [
      { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
    ]);

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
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
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" }); // shiftType org check
    const dates = ["2025-08-30", "2025-08-31"];
    const windows = [
      { startTime: "11:00", endTime: "13:00", maxSlots: 5 },
      { startTime: "16:00", endTime: "18:00", maxSlots: 5 },
    ];

    const result = await bulkCreateShifts(TOKEN, "type-123", dates, windows);

    expect(result.success).toBe(true);
    const inserted = mocks.mockInsertValues.mock.calls[0][0];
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
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(TOKEN, "type-123", ["2025-08-30"], []);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("time window");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("rejects a time window whose end is not after its start", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      ["2025-08-30"],
      [{ startTime: "18:00", endTime: "16:00", maxSlots: 5 }],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("End time must be after start time");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("rejects when no dates are provided", async () => {
    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      [],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("at least one date");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("rejects a malformed date", async () => {
    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      ["08/30/2025"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("YYYY-MM-DD");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects when any window has maxSlots below one", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      ["2025-08-30"],
      [
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
        { startTime: "13:00", endTime: "15:00", maxSlots: 0 },
      ],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("at least 1");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("rejects duplicate time windows", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      ["2025-08-30"],
      [
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
        { startTime: "09:00", endTime: "12:00", maxSlots: 6 },
      ],
    );

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("duplicate time windows");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses dates that cross out of the scope's year instead of splitting them across years", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      TOKEN,
      "type-123",
      ["2025-12-31", "2026-01-01"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("2026-01-01 is outside year 2025") });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("stamps every row with the rendered event and its year", async () => {
    mocks.requireShiftScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2026, eventId: "event-a" },
    });
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "event-a",
      "type-123",
      ["2026-08-30", "2026-08-31"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result.success).toBe(true);
    const inserted = mocks.mockInsertValues.mock.calls[0][0] as Array<Record<string, unknown>>;
    expect(inserted).toHaveLength(2);
    for (const row of inserted) expect(row).toMatchObject({ year: 2026, eventId: "event-a" });
  });

  it("refuses the whole batch when any date falls outside the event's window", async () => {
    mocks.requireShiftScope.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-user",
      scope: { year: 2026, eventId: "event-a" },
    });
    mocks.loadEventWindow.mockResolvedValue({ startDate: "2026-08-23", endDate: "2026-09-08" });
    mocks.mockFindFirst.mockResolvedValueOnce({ id: "type-123" });

    const result = await bulkCreateShifts(
      "event-a",
      "type-123",
      ["2026-08-30", "2026-01-02"],
      [{ startTime: "09:00", endTime: "12:00", maxSlots: 6 }],
    );

    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining("2026-01-02 is outside this event"),
    });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });
});

describe("deleteShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
  });

  it("deletes a shift in scope after locking it", async () => {
    const result = await deleteShift(TOKEN, "shift-123");

    expect(result.success).toBe(true);
    expect(mocks.lockShifts).toHaveBeenCalledWith(expect.anything(), "org-1", ["shift-123"]);
    expect(mocks.mockDeleteFn).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("refuses another event's shift as not found, checked on the locked row", async () => {
    mocks.lockShifts.mockResolvedValueOnce([{ id: "shift-123", event_id: "event-b", year: 2025 }]);

    const result = await deleteShift(TOKEN, "shift-123");

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Shift not found") });
    expect(mocks.mockDeleteFn).not.toHaveBeenCalled();
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates shift max_slots", async () => {
    const result = await updateShift(TOKEN, "shift-123", { max_slots: 10 });

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith(
      "shift-123",
      "org-1",
      expect.objectContaining({ maxSlots: 10 }),
      expect.anything(),
    );
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("updates shift with multiple fields", async () => {
    const result = await updateShift(TOKEN, "shift-123", {
      max_slots: 15,
      notes: "Updated notes",
      start_time: "10:00",
      end_time: "14:00",
    });

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith(
      expect.any(String),
      "org-1",
      expect.objectContaining({
        maxSlots: 15,
        notes: "Updated notes",
        startTime: "10:00",
        endTime: "14:00",
      }),
      expect.anything(),
    );
  });

  it("refuses a shift outside the rendered scope, checked on the locked row", async () => {
    mocks.lockShifts.mockResolvedValueOnce([{ id: "shift-123", event_id: "event-b", year: 2025 }]);

    const result = await updateShift(TOKEN, "shift-123", { notes: "moved?" });

    expect(result.success).toBe(false);
    expect(mocks.updateShiftRecord).not.toHaveBeenCalled();
  });

  it("never moves a shift to another event or year, whatever a direct call sends", async () => {
    const updates = { notes: "x", eventId: "event-b", year: 2030, event_id: "event-b" } as unknown as {
      notes: string;
    };

    const result = await updateShift(TOKEN, "shift-123", updates);

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith("shift-123", "org-1", { notes: "x" }, expect.anything());
  });

  it("rejects invalid max_slots updates", async () => {
    const result = await updateShift(TOKEN, "shift-123", { max_slots: 0 });

    expect(result.success).toBe(false);
    expect(mocks.updateShiftRecord).not.toHaveBeenCalled();
  });

  it("rejects update times where end time is not after start time", async () => {
    const result = await updateShift(TOKEN, "shift-123", { start_time: "17:00", end_time: "08:00" });

    expect(result.success).toBe(false);
    expect(mocks.updateShiftRecord).not.toHaveBeenCalled();
  });
});

describe("updateShift – individual field branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
  });

  it("updates only notes", async () => {
    const result = await updateShift(TOKEN, "shift-1", { notes: "new note" });

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith("shift-1", "org-1", { notes: "new note" }, expect.anything());
  });

  it("updates only start_time", async () => {
    const result = await updateShift(TOKEN, "shift-1", { start_time: "08:00" });

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith("shift-1", "org-1", { startTime: "08:00" }, expect.anything());
  });

  it("updates only end_time", async () => {
    const result = await updateShift(TOKEN, "shift-1", { end_time: "17:00" });

    expect(result.success).toBe(true);
    expect(mocks.updateShiftRecord).toHaveBeenCalledWith("shift-1", "org-1", { endTime: "17:00" }, expect.anything());
  });

  it("rejects empty update when no fields provided", async () => {
    const result = await updateShift(TOKEN, "shift-1", {});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No fields to update");
    }
  });
});
