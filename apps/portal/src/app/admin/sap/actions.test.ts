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
  mockSelectLimit,
  mockSelectWhere,
  mockTransaction,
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
  mockSelectLimit: vi.fn(),
  mockSelectWhere: vi.fn(),
  mockTransaction: vi.fn(),
}));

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
  transaction: mockTransaction,
  query: {
    sapDayAllocations: { findFirst: vi.fn() },
    sapAllocations: { findFirst: vi.fn() },
    profiles: { findFirst: vi.fn() },
  },
};

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));

const { addDayAllocation, updateAllocation, createAssignment, deleteAssignment } = await import("./actions");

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

    mockSelectWhere.mockResolvedValue(undefined);
    mockSelectLimit.mockResolvedValue(undefined);
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: mockSelectWhere.mockReturnValue({ limit: mockSelectLimit }),
      }),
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

  it("createAssignment: inserts with org scope and derived year", async () => {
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
