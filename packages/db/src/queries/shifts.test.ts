import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelectForUpdate,
  mockSelectExisting,
  mockInsertReturning,
  mockInsertValues,
  mockShiftsFindMany,
  mockShiftsFindFirst,
  mockSelect,
  mockTopInsertReturning,
  mockTopInsertValues,
  mockUpdateReturning,
  mockUpdateSet,
  mockDeleteReturning,
} = vi.hoisted(() => {
  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi.fn(() => ({
    returning: () => mockInsertReturning(),
  }));
  const mockTopInsertReturning = vi.fn();
  const mockTopInsertValues = vi.fn(() => ({
    returning: () => mockTopInsertReturning(),
  }));
  const mockUpdateReturning = vi.fn();
  const mockUpdateSet = vi.fn(() => ({
    where: () => ({ returning: () => mockUpdateReturning() }),
  }));
  const mockDeleteReturning = vi.fn();
  return {
    mockSelectForUpdate: vi.fn(),
    mockSelectExisting: vi.fn(),
    mockInsertReturning,
    mockInsertValues,
    mockShiftsFindMany: vi.fn(),
    mockShiftsFindFirst: vi.fn(),
    mockSelect: vi.fn(),
    mockTopInsertReturning,
    mockTopInsertValues,
    mockUpdateReturning,
    mockUpdateSet,
    mockDeleteReturning,
  };
});

vi.mock("../client", () => ({
  dbAdmin: {
    select: mockSelect,
    query: {
      shifts: {
        findMany: mockShiftsFindMany,
        findFirst: mockShiftsFindFirst,
      },
    },
    insert: () => ({ values: mockTopInsertValues }),
    update: () => ({ set: mockUpdateSet }),
    delete: () => ({ where: () => ({ returning: () => mockDeleteReturning() }) }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: () => mockSelectForUpdate(),
            }),
          }),
        }),
        insert: () => ({ values: mockInsertValues }),
      };
      let selectCallCount = 0;
      tx.select = () => ({
        from: () => ({
          where: () => {
            selectCallCount += 1;
            if (selectCallCount === 1) {
              return { for: () => mockSelectForUpdate() };
            }
            return mockSelectExisting() as unknown;
          },
        }),
      });
      return fn(tx);
    },
  },
}));

import {
  assignMemberToShift,
  createShift,
  deleteShift,
  getShiftById,
  listAdminShifts,
  listShifts,
  setShiftPublished,
  updateShift,
} from "./shifts";

describe("listShifts", () => {
  beforeEach(() => {
    mockShiftsFindMany.mockReset();
    mockShiftsFindMany.mockResolvedValue([]);
  });

  it("applies date, year, type, and published filters", async () => {
    await listShifts("org-1", {
      fromDate: "2026-08-01",
      toDate: "2026-09-01",
      year: 2026,
      shiftTypeId: "type-1",
      publishedOnly: true,
    });
    expect(mockShiftsFindMany).toHaveBeenCalledOnce();
    expect(mockShiftsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.anything(),
        with: expect.objectContaining({
          shiftType: expect.anything(),
          shiftSignups: expect.objectContaining({
            columns: expect.objectContaining({ canceledAt: true, waitlistedAt: true }),
          }),
        }),
        orderBy: expect.anything(),
      }),
    );
  });

  it("works with no filters", async () => {
    await listShifts("org-1");
    expect(mockShiftsFindMany).toHaveBeenCalledOnce();
    expect(mockShiftsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.anything(),
        orderBy: expect.anything(),
      }),
    );
  });
});

describe("listAdminShifts", () => {
  beforeEach(() => {
    mockSelect.mockReset();
    let selection = 0;
    const shiftsPage = [
      {
        id: "shift-1",
        orgId: "org-1",
        shiftDate: "2026-08-25",
        year: 2026,
        shiftTypeId: "type-1",
        shiftTypeName: "Kitchen",
        shiftTypeDescription: null,
        shiftTypeDurationHours: "3.00",
      },
      {
        id: "shift-2",
        orgId: "org-1",
        shiftDate: "2026-08-26",
        year: 2026,
        shiftTypeId: "type-2",
        shiftTypeName: "Build",
        shiftTypeDescription: null,
        shiftTypeDurationHours: "2.00",
      },
    ];
    const signupRows = [
      {
        id: "signup-1",
        userId: "member-1",
        status: "signed_up",
        role: "volunteer",
        forceAssigned: true,
        canceledAt: null,
        waitlistedAt: null,
        memberId: "member-1",
        memberName: "Ada",
        dietaryRestrictions: ["nuts"],
        shiftId: "shift-1",
      },
      {
        id: "signup-2",
        userId: "member-2",
        status: "signed_up",
        role: "lead",
        forceAssigned: false,
        canceledAt: "2026-08-01T00:00:00Z",
        waitlistedAt: null,
        memberId: null,
        memberName: null,
        dietaryRestrictions: null,
        shiftId: "shift-1",
      },
    ];
    mockSelect.mockImplementation(() => {
      const current = selection++;
      const builder = {
        from: vi.fn(() => builder),
        leftJoin: vi.fn(() => builder),
        where: vi.fn(() => builder),
        orderBy: vi.fn(() => (current === 0 ? builder : Promise.resolve(signupRows))),
        limit: vi.fn(() => builder),
        offset: vi.fn(() => Promise.resolve(shiftsPage)),
      };
      return builder;
    });
  });

  it("pages shifts before fetching and grouping org-scoped signup profiles", async () => {
    const rows = await listAdminShifts("org-1", { year: 2026, limit: 2, offset: 4 });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.shiftSignups).toEqual([
      expect.objectContaining({
        id: "signup-1",
        forceAssigned: true,
        canceledAt: null,
        waitlistedAt: null,
        member: { id: "member-1", name: "Ada", dietaryRestrictions: ["nuts"] },
      }),
      expect.objectContaining({ id: "signup-2", member: null, canceledAt: "2026-08-01T00:00:00Z" }),
    ]);
    expect(rows[1]?.shiftSignups).toEqual([]);
    expect(mockSelect).toHaveBeenCalledTimes(2);
  });
});

describe("getShiftById", () => {
  beforeEach(() => {
    mockShiftsFindFirst.mockReset();
  });

  it("returns shift row", async () => {
    mockShiftsFindFirst.mockResolvedValue({ id: "s1", orgId: "org-1" });
    await expect(getShiftById("s1", "org-1")).resolves.toEqual({ id: "s1", orgId: "org-1" });
  });
});

describe("createShift", () => {
  beforeEach(() => {
    mockTopInsertReturning.mockReset();
    mockTopInsertValues.mockReset();
    mockShiftsFindFirst.mockReset();
    mockTopInsertValues.mockImplementation(() => ({ returning: () => mockTopInsertReturning() }));
  });

  it("inserts org-scoped values and returns the refreshed shift", async () => {
    mockTopInsertReturning.mockResolvedValue([{ id: "shift-new" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-new", orgId: "org-1" });

    const result = await createShift("org-1", {
      shiftTypeId: "type-1",
      shiftDate: "2026-08-25",
      year: 2026,
      maxSlots: 4,
      isPublished: true,
    });

    expect(mockTopInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        shiftTypeId: "type-1",
        shiftDate: "2026-08-25",
        year: 2026,
        maxSlots: 4,
        isPublished: true,
      }),
    );
    expect(result).toEqual({ id: "shift-new", orgId: "org-1" });
  });

  it("returns undefined when the insert yields no row", async () => {
    mockTopInsertReturning.mockResolvedValue([]);
    await expect(
      createShift("org-1", { shiftTypeId: "t", shiftDate: "2026-08-25", year: 2026 }),
    ).resolves.toBeUndefined();
  });
});

describe("updateShift", () => {
  beforeEach(() => {
    mockUpdateReturning.mockReset();
    mockUpdateSet.mockReset();
    mockShiftsFindFirst.mockReset();
    mockUpdateSet.mockImplementation(() => ({ where: () => ({ returning: () => mockUpdateReturning() }) }));
  });

  it("sets only the provided columns and returns the refreshed shift", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1", orgId: "org-1", maxSlots: 10 });

    const result = await updateShift("shift-1", "org-1", { maxSlots: 10 });

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ maxSlots: 10, updatedAt: expect.any(String) }),
    );
    expect(result).toEqual({ id: "shift-1", orgId: "org-1", maxSlots: 10 });
  });

  it("returns undefined when no row matches (wrong org)", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    await expect(updateShift("shift-1", "other-org", { maxSlots: 10 })).resolves.toBeUndefined();
  });
});

describe("setShiftPublished", () => {
  beforeEach(() => {
    mockUpdateReturning.mockReset();
    mockUpdateSet.mockReset();
    mockShiftsFindFirst.mockReset();
    mockUpdateSet.mockImplementation(() => ({ where: () => ({ returning: () => mockUpdateReturning() }) }));
  });

  it("toggles isPublished and returns the refreshed shift", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: "shift-1" }]);
    mockShiftsFindFirst.mockResolvedValue({ id: "shift-1", orgId: "org-1", isPublished: true });

    const result = await setShiftPublished("shift-1", "org-1", true);

    expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ isPublished: true }));
    expect(result).toEqual({ id: "shift-1", orgId: "org-1", isPublished: true });
  });

  it("returns undefined when the shift isn't in the org", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    await expect(setShiftPublished("shift-1", "other-org", false)).resolves.toBeUndefined();
  });
});

describe("deleteShift", () => {
  beforeEach(() => {
    mockDeleteReturning.mockReset();
  });

  it("returns true when a row is deleted", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: "shift-1" }]);
    await expect(deleteShift("shift-1", "org-1")).resolves.toBe(true);
  });

  it("returns false when no row matches the org", async () => {
    mockDeleteReturning.mockResolvedValue([]);
    await expect(deleteShift("shift-1", "other-org")).resolves.toBe(false);
  });
});

describe("assignMemberToShift", () => {
  const baseInput = { orgId: "org-1", shiftId: "shift-1", userId: "user-new" };

  beforeEach(() => {
    mockSelectForUpdate.mockReset();
    mockSelectExisting.mockReset();
    mockInsertReturning.mockReset();
    mockInsertValues.mockReset();
    mockInsertReturning.mockResolvedValue([{ id: "signup-new" }]);
    mockInsertValues.mockImplementation(() => ({ returning: () => mockInsertReturning() }));
  });

  it("throws when the shift doesn't exist in this org", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("Shift not found");
  });

  it("throws when the member is already on the shift", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "existing", userId: "user-new" }]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("already signed up");
  });

  it("throws when the shift is full", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 1 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "s1", userId: "u1" }]);
    await expect(assignMemberToShift(baseInput)).rejects.toThrow("Shift is full");
  });

  it("inserts a force_assigned signup when there's capacity", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([]);

    const result = await assignMemberToShift({ ...baseInput, assignedByUserId: "admin-1", role: "lead" });

    expect(result).toEqual({ id: "signup-new" });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "user-new",
        signedUpByUserId: "admin-1",
        role: "lead",
        status: "confirmed",
        forceAssigned: true,
        orgId: "org-1",
      }),
    );
  });
});
