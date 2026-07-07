import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelectForUpdate,
  mockSelectExisting,
  mockInsertReturning,
  mockInsertValues,
  mockShiftsFindMany,
  mockShiftsFindFirst,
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
    mockTopInsertReturning,
    mockTopInsertValues,
    mockUpdateReturning,
    mockUpdateSet,
    mockDeleteReturning,
  };
});

vi.mock("../client", () => ({
  dbAdmin: {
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
  listShifts,
  setShiftPublished,
  signupForShift,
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
          shiftSignups: expect.anything(),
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

describe("getShiftById", () => {
  beforeEach(() => {
    mockShiftsFindFirst.mockReset();
  });

  it("returns shift row", async () => {
    mockShiftsFindFirst.mockResolvedValue({ id: "s1", orgId: "org-1" });
    await expect(getShiftById("s1", "org-1")).resolves.toEqual({ id: "s1", orgId: "org-1" });
  });
});

describe("signupForShift", () => {
  const baseInput = { orgId: "org-1", shiftId: "shift-1", userId: "user-new" };

  beforeEach(() => {
    mockSelectForUpdate.mockReset();
    mockSelectExisting.mockReset();
    mockInsertReturning.mockReset();
    mockInsertValues.mockReset();
    mockInsertReturning.mockResolvedValue([{ id: "signup-new" }]);
    mockInsertValues.mockImplementation(() => ({
      returning: () => mockInsertReturning(),
    }));
  });

  it("throws when the shift doesn't exist in this org", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([]);
    await expect(signupForShift(baseInput)).rejects.toThrow("Shift not found");
  });

  it("throws when the member is already signed up", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "existing", userId: "user-new" }]);
    await expect(signupForShift(baseInput)).rejects.toThrow("already signed up");
  });

  it("throws when the shift is at capacity", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 2 }]);
    mockSelectExisting.mockResolvedValueOnce([
      { id: "s1", userId: "u1" },
      { id: "s2", userId: "u2" },
    ]);
    await expect(signupForShift(baseInput)).rejects.toThrow("Shift is full");
  });

  it("allows signup when there's capacity", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([{ id: "s1", userId: "u1" }]);

    const result = await signupForShift(baseInput);

    expect(result).toEqual({ id: "signup-new" });
  });

  it("allows signup when maxSlots is null (unlimited)", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: null }]);
    mockSelectExisting.mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, userId: `u${i}` })));

    const result = await signupForShift(baseInput);

    expect(result).toEqual({ id: "signup-new" });
  });

  it("throws when insert returns no row", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([]);
    mockInsertReturning.mockResolvedValueOnce([]);
    await expect(signupForShift(baseInput)).rejects.toThrow("Failed to sign up for shift");
  });

  it("passes signedUpByUserId and role into insert", async () => {
    mockSelectForUpdate.mockResolvedValueOnce([{ id: "shift-1", maxSlots: 6 }]);
    mockSelectExisting.mockResolvedValueOnce([]);
    await signupForShift({
      ...baseInput,
      signedUpByUserId: "admin-1",
      role: "lead",
    });
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "user-new",
        signedUpByUserId: "admin-1",
        role: "lead",
        status: "confirmed",
        orgId: "org-1",
      }),
    );
    expect(mockInsertReturning).toHaveBeenCalled();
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
