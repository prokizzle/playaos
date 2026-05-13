import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelectForUpdate,
  mockSelectExisting,
  mockInsertReturning,
  mockInsertValues,
  mockShiftsFindMany,
  mockShiftsFindFirst,
} = vi.hoisted(() => {
  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi.fn(() => ({
    returning: () => mockInsertReturning(),
  }));
  return {
    mockSelectForUpdate: vi.fn(),
    mockSelectExisting: vi.fn(),
    mockInsertReturning,
    mockInsertValues,
    mockShiftsFindMany: vi.fn(),
    mockShiftsFindFirst: vi.fn(),
  };
});

vi.mock("../client", () => ({
  db: {
    query: {
      shifts: {
        findMany: mockShiftsFindMany,
        findFirst: mockShiftsFindFirst,
      },
    },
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

import { getShiftById, listShifts, signupForShift } from "./shifts";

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
