import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockGetActiveYear,
  mockInvalidateAdminSap,
  mockInsert,
  mockUpdate,
  mockDelete,
  mockSelect,
  mockValues,
  mockSet,
  mockWhere,
  mockReturning,
  mockSelectWhere,
  mockTransaction,
  mockForUpdate,
  mockExecute,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockInvalidateAdminSap: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockSelect: vi.fn(),
  mockValues: vi.fn(),
  mockSet: vi.fn(),
  mockWhere: vi.fn(),
  mockReturning: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockTransaction: vi.fn(),
  mockForUpdate: vi.fn(),
  mockExecute: vi.fn(),
}));

/**
 * Minimal Drizzle select-chain stub: resolves to `rows` when awaited, and also
 * supports `.for("update")` / `.limit()` (each returns a promise of `rows`).
 */
function selectChain(rows: unknown) {
  const promise = Promise.resolve(rows) as Promise<unknown> & {
    for: () => { limit: () => Promise<unknown> };
    limit: () => Promise<unknown>;
  };
  promise.for = () => {
    mockForUpdate();
    return { limit: () => Promise.resolve(rows) };
  };
  promise.limit = () => Promise.resolve(rows);
  return promise;
}

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminSap: mockInvalidateAdminSap },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: mockGetActiveYear,
}));

const mockDb = {
  insert: mockInsert,
  update: mockUpdate,
  delete: mockDelete,
  select: mockSelect,
  execute: mockExecute,
  transaction: mockTransaction,
  query: {
    sapDayAllocations: { findFirst: vi.fn() },
    sapAllocations: { findFirst: vi.fn() },
    profiles: { findFirst: vi.fn() },
  },
};

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));

const {
  addDayAllocation,
  updateAllocation,
  updateDayAllocation,
  createAssignment,
  updateAssignment,
  deleteDayAllocation,
  deleteAssignment,
} = await import("./actions");

function dayForm(overrides?: Record<string, string>) {
  const fd = new FormData();
  fd.set("accessDate", "2026-08-25");
  fd.set("slotsAvailable", "20");
  fd.set("notes", "Gate opens");
  for (const [k, v] of Object.entries(overrides ?? {})) fd.set(k, v);
  return fd;
}

function allocForm(overrides?: Record<string, string>) {
  const fd = new FormData();
  fd.set("totalAllocated", "100");
  fd.set("notes", "Overall cap");
  for (const [k, v] of Object.entries(overrides ?? {})) fd.set(k, v);
  return fd;
}

function assignForm(overrides?: Record<string, string>) {
  const fd = new FormData();
  fd.set("userId", "11111111-1111-4111-8111-111111111111");
  fd.set("sapNumber", "SAP-001");
  fd.set("vehicleDescription", "Blue RV");
  fd.set("licensePlate", "ABC123");
  fd.set("arrivalDate", "2026-08-25");
  fd.set("notes", "Early arrival");
  for (const [k, v] of Object.entries(overrides ?? {})) fd.set(k, v);
  return fd;
}

describe("SAP actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026, label: "2026" });

    // Default: no existing day allocation (no conflict).
    mockDb.query.sapDayAllocations.findFirst.mockResolvedValue(null);
    mockDb.query.sapAllocations.findFirst.mockResolvedValue(null);
    // Default: member exists.
    mockDb.query.profiles.findFirst.mockResolvedValue({ id: "11111111-1111-4111-8111-111111111111" });

    mockInsert.mockReturnValue({ values: mockValues });
    mockValues.mockResolvedValue(undefined);
    mockUpdate.mockReturnValue({
      set: mockSet.mockReturnValue({ where: mockWhere }),
    });
    mockSet.mockReturnValue({ where: mockWhere });
    mockWhere.mockReturnValue({ returning: mockReturning });
    mockWhere.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: "ok" }]);
    mockDelete.mockReturnValue({ where: mockWhere });
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
      // Stub transaction as pass-through: call the inner fn with mockDb as tx.
      await fn(mockDb);
    });

    mockExecute.mockResolvedValue(undefined);
    // Default count select resolves to zero; tests that read a day/assignment
    // row override with mockReturnValueOnce.
    mockSelectWhere.mockReturnValue(selectChain([{ assigned: 0 }]));
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({ where: mockSelectWhere }),
    });
  });

  // -- addDayAllocation --

  it("addDayAllocation: requires admin context", async () => {
    await addDayAllocation(dayForm());
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("addDayAllocation: returns VALIDATION for missing accessDate", async () => {
    const result = await addDayAllocation(dayForm({ accessDate: "" }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("addDayAllocation: returns VALIDATION for negative slots", async () => {
    const result = await addDayAllocation(dayForm({ slotsAvailable: "-1" }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
  });

  it("addDayAllocation: inserts with org scope and invalidates cache", async () => {
    const result = await addDayAllocation(dayForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockValues).toHaveBeenCalledWith({
      year: 2026,
      accessDate: "2026-08-25",
      slotsAvailable: 20,
      notes: "Gate opens",
      orgId: "org-1",
    });
    expect(mockInvalidateAdminSap).toHaveBeenCalledTimes(1);
  });

  it("addDayAllocation: refuses a cap below assignments already on an uncapped date", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 5 }]));

    const result = await addDayAllocation(dayForm({ slotsAvailable: "2" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  // -- updateAllocation --

  it("updateAllocation: inserts when no existing row", async () => {
    const result = await updateAllocation(allocForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockValues).toHaveBeenCalledWith({
      year: 2026,
      totalAllocated: 100,
      notes: "Overall cap",
      orgId: "org-1",
    });
  });

  it("updateAllocation: updates when existing row in same org", async () => {
    mockDb.query.sapAllocations.findFirst.mockResolvedValue({ orgId: "org-1" });

    const result = await updateAllocation(allocForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("updateAllocation: returns VALIDATION for negative total", async () => {
    const result = await updateAllocation(allocForm({ totalAllocated: "-5" }));
    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
  });

  // -- updateDayAllocation --

  function dayUpdateForm(overrides?: Record<string, string>) {
    const fd = new FormData();
    fd.set("allocationId", "33333333-3333-4333-8333-333333333333");
    fd.set("slotsAvailable", "20");
    for (const [k, v] of Object.entries(overrides ?? {})) fd.set(k, v);
    return fd;
  }

  it("updateDayAllocation: locks the row then rejects a reduction below the assigned count", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 5 }]));

    const result = await updateDayAllocation(dayUpdateForm({ slotsAvailable: "2" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("updateDayAllocation: updates slots when the reduction is within the assigned count", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 5 }]));

    const result = await updateDayAllocation(dayUpdateForm({ slotsAvailable: "8" }));

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockInvalidateAdminSap).toHaveBeenCalledTimes(1);
  });

  it("updateDayAllocation: reports NOT_FOUND when the row disappeared under the lock", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([]));

    const result = await updateDayAllocation(dayUpdateForm({ slotsAvailable: "8" }));

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // -- createAssignment --

  it("createAssignment: requires admin context", async () => {
    await createAssignment(assignForm());
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("createAssignment: verifies member belongs to org", async () => {
    mockDb.query.profiles.findFirst.mockResolvedValue(null);

    const result = await createAssignment(assignForm());

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND", error: "Member not found" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("createAssignment: locks the day-allocation row before inserting", async () => {
    // No day row for this date → uncapped, only the lock select runs.
    mockSelectWhere.mockReturnValueOnce(selectChain([]));

    await createAssignment(assignForm());

    expect(mockForUpdate).toHaveBeenCalledTimes(1);
    expect(mockForUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockValues.mock.invocationCallOrder[0]);
  });

  it("createAssignment: skips the lock when there is no arrival date", async () => {
    await createAssignment(assignForm({ arrivalDate: "" }));
    expect(mockSelectWhere).not.toHaveBeenCalled();
    expect(mockForUpdate).not.toHaveBeenCalled();
  });

  it("createAssignment: refuses an over-capacity insert", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", orgId: "org-1", slotsAvailable: 1 }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 1 }]));

    const result = await createAssignment(assignForm());

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("createAssignment: fails closed when the day row belongs to another org", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", orgId: "org-2", slotsAvailable: 5 }]));

    const result = await createAssignment(assignForm());

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockInsert).not.toHaveBeenCalled();
  });

  // -- updateAssignment --

  function assignUpdateForm(overrides?: Record<string, string>) {
    const fd = new FormData();
    fd.set("assignmentId", "44444444-4444-4444-8444-444444444444");
    fd.set("sapNumber", "SAP-002");
    fd.set("arrivalDate", "2026-08-25");
    for (const [k, v] of Object.entries(overrides ?? {})) fd.set(k, v);
    return fd;
  }

  it("updateAssignment: locks the assignment and skips the capacity check when the date is unchanged", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-25" }]));

    const result = await updateAssignment(assignUpdateForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockForUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("updateAssignment: refuses moving an assignment onto a full day", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "assign-1", year: 2026, arrivalDate: "2026-08-01" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", orgId: "org-1", slotsAvailable: 1 }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 1 }]));

    const result = await updateAssignment(assignUpdateForm({ arrivalDate: "2026-08-25" }));

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // -- deleteDayAllocation --

  it("deleteDayAllocation: locks the row and refuses while assignments still reference it", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 2 }]));

    const fd = new FormData();
    fd.set("allocationId", "33333333-3333-4333-8333-333333333333");
    const result = await deleteDayAllocation(fd);

    expect(result).toMatchObject({ success: false, code: "CONFLICT" });
    expect(mockExecute).toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("deleteDayAllocation: reports NOT_FOUND when the row disappeared under the lock", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([]));

    const fd = new FormData();
    fd.set("allocationId", "33333333-3333-4333-8333-333333333333");
    const result = await deleteDayAllocation(fd);

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("deleteDayAllocation: deletes when no assignments reference the day", async () => {
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1", year: 2026, accessDate: "2026-08-25" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ id: "day-1" }]));
    mockSelectWhere.mockReturnValueOnce(selectChain([{ assigned: 0 }]));

    const fd = new FormData();
    fd.set("allocationId", "33333333-3333-4333-8333-333333333333");
    const result = await deleteDayAllocation(fd);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  it("createAssignment: inserts with org scope and derived year", async () => {
    // No day row for this date → uncapped.
    mockSelectWhere.mockReturnValueOnce(selectChain([]));

    const result = await createAssignment(assignForm());

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockValues).toHaveBeenCalledWith({
      userId: "11111111-1111-4111-8111-111111111111",
      year: 2026,
      sapNumber: "SAP-001",
      vehicleDescription: "Blue RV",
      licensePlate: "ABC123",
      arrivalDate: "2026-08-25",
      notes: "Early arrival",
      orgId: "org-1",
    });
    expect(mockInvalidateAdminSap).toHaveBeenCalledTimes(1);
  });

  // -- deleteAssignment --

  it("deleteAssignment: returns NOT_FOUND for missing assignment", async () => {
    mockReturning.mockResolvedValueOnce([]);
    const fd = new FormData();
    fd.set("assignmentId", "22222222-2222-4222-8222-222222222222");

    const result = await deleteAssignment(fd);

    expect(result).toMatchObject({ success: false, code: "NOT_FOUND" });
  });

  it("deleteAssignment: deletes with org scope", async () => {
    const fd = new FormData();
    fd.set("assignmentId", "22222222-2222-4222-8222-222222222222");

    const result = await deleteAssignment(fd);

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockInvalidateAdminSap).toHaveBeenCalledTimes(1);
  });
});
