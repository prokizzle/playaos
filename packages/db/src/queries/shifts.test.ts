import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectForUpdate = vi.fn();
const mockSelectExisting = vi.fn();
const mockInsertReturning = vi.fn();

vi.mock("../client", () => ({
  db: {
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: () => mockSelectForUpdate(),
            }),
          }),
        }),
        insert: () => ({ values: () => ({ returning: () => mockInsertReturning() }) }),
      };
      // The second select inside the transaction (existing signups) doesn't use .for()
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

import { signupForShift } from "./shifts";

describe("signupForShift", () => {
  const baseInput = { orgId: "org-1", shiftId: "shift-1", userId: "user-new" };

  beforeEach(() => {
    mockSelectForUpdate.mockReset();
    mockSelectExisting.mockReset();
    mockInsertReturning.mockReset();
    mockInsertReturning.mockResolvedValue([{ id: "signup-new" }]);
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
});
