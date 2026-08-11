import { beforeEach, describe, expect, it, vi } from "vitest";

const mockTransaction = vi.fn();
const mockSelectLimit = vi.fn();
const mockInsertValues = vi.fn();
const mockOnConflictDoUpdate = vi.fn(() => Promise.resolve());
const mockDeleteReturning = vi.fn();
const mockUpdateReturning = vi.fn();

vi.mock("../client", () => ({
  dbAdmin: {
    transaction: (...args: unknown[]) => mockTransaction(...args),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: (...a: unknown[]) => mockSelectLimit(...a),
          orderBy: () => Promise.resolve([]),
        }),
        leftJoin: () => ({
          where: () => ({
            groupBy: () => ({
              orderBy: () => Promise.resolve([]),
            }),
          }),
        }),
        innerJoin: () => ({
          where: () => Promise.resolve([]),
        }),
      }),
    }),
    insert: () => ({
      values: (...args: unknown[]) => {
        mockInsertValues(...args);
        return {
          onConflictDoUpdate: mockOnConflictDoUpdate,
          returning: () => Promise.resolve([{ id: "c1" }]),
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: (...args: unknown[]) => mockUpdateReturning(...args),
        }),
      }),
    }),
    delete: () => ({
      where: () => ({
        returning: (...args: unknown[]) => mockDeleteReturning(...args),
      }),
    }),
  },
}));

import { placePackingItem, unpackPackingItem } from "./packing-placement";

describe("placePackingItem / unpackPackingItem", () => {
  beforeEach(() => {
    mockTransaction.mockReset();
    mockSelectLimit.mockReset();
    mockInsertValues.mockClear();
    mockOnConflictDoUpdate.mockClear();
    mockDeleteReturning.mockReset();
  });

  it("places into an owned container and upserts status packed", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([{ id: "bag-1" }]),
            }),
          }),
        }),
        insert: () => ({
          values: (v: unknown) => {
            mockInsertValues(v);
            return { onConflictDoUpdate: mockOnConflictDoUpdate };
          },
        }),
      };
      await fn(tx);
    });

    await placePackingItem("user-1", { slug: "water/bottle", containerId: "bag-1", year: 2026 });

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        supabaseUserId: "user-1",
        slug: "water/bottle",
        year: 2026,
        containerId: "bag-1",
      }),
    );
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        supabaseUserId: "user-1",
        slug: "water/bottle",
        year: 2026,
        status: "packed",
      }),
    );
  });

  it("rejects a container the caller does not own", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve([]),
            }),
          }),
        }),
        insert: () => ({
          values: () => ({ onConflictDoUpdate: mockOnConflictDoUpdate }),
        }),
      };
      await fn(tx);
    });

    await expect(placePackingItem("user-1", { slug: "x", containerId: "foreign", year: 2026 })).rejects.toThrow(
      /not found or not owned/,
    );
  });

  it("unpacks by deleting placement and setting status have", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<boolean>) => {
      const tx = {
        delete: () => ({
          where: () => ({
            returning: () => Promise.resolve([{ id: "p1" }]),
          }),
        }),
        insert: () => ({
          values: (v: unknown) => {
            mockInsertValues(v);
            return { onConflictDoUpdate: mockOnConflictDoUpdate };
          },
        }),
      };
      return fn(tx);
    });

    const ok = await unpackPackingItem("user-1", { slug: "water/bottle", year: 2026 });
    expect(ok).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "water/bottle", status: "have", year: 2026 }),
    );
  });
});
