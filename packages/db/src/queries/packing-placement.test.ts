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

import { deleteContainer, placePackingItem, unpackPackingItem } from "./packing-placement";

describe("placePackingItem / unpackPackingItem", () => {
  beforeEach(() => {
    mockTransaction.mockReset();
    mockSelectLimit.mockReset();
    mockInsertValues.mockClear();
    mockOnConflictDoUpdate.mockClear();
    mockDeleteReturning.mockReset();
  });

  it("places into an owned container and upserts status packed", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute: vi.fn(async () => [{ id: "bag-1" }]),
        insert: () => ({
          values: (v: unknown) => {
            mockInsertValues(v);
            return { onConflictDoUpdate: mockOnConflictDoUpdate };
          },
        }),
      };
      return fn(tx);
    });

    const written = await placePackingItem("user-1", { slug: "water/bottle", containerId: "bag-1", year: 2026 });
    expect(written).toBe(true);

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

  function campTx(itemRows: unknown[]) {
    // First execute call is the container share lock (returns the owned row); the rest are advisory locks.
    const execute = vi.fn(async (_q?: unknown) => (execute.mock.calls.length === 1 ? [{ id: "bag-1" }] : []));
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute,
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve(mockSelectLimit() ?? []),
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
      return fn(tx);
    });
    mockSelectLimit.mockReturnValueOnce(itemRows);
    return execute;
  }

  const CAMP_SLUG = "camp:11111111-1111-4111-8111-111111111111";

  it("locks and upserts for a camp slug whose item still exists", async () => {
    const execute = campTx([{ id: "11111111-1111-4111-8111-111111111111" }]);
    const written = await placePackingItem("user-1", { slug: CAMP_SLUG, containerId: "bag-1", year: 2026 });
    expect(written).toBe(true);
    // container share lock, the camp-item advisory lock, then the user's per-year packing lock
    expect(execute).toHaveBeenCalledTimes(3);
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
  });

  it("persists the canonical lowercase slug for an uppercase camp slug", async () => {
    campTx([{ id: "11111111-1111-4111-8111-111111111111" }]);
    await placePackingItem("user-1", {
      slug: CAMP_SLUG.toUpperCase().replace("CAMP:", "camp:"),
      containerId: "bag-1",
      year: 2026,
    });
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ slug: CAMP_SLUG }));
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    for (const call of mockInsertValues.mock.calls) {
      expect(call[0]).toEqual(expect.objectContaining({ slug: CAMP_SLUG }));
    }
  });

  it("skips the write for a malformed camp: slug", async () => {
    const execute = campTx([]);
    const written = await placePackingItem("user-1", { slug: "camp:not-a-uuid", containerId: "bag-1", year: 2026 });
    expect(written).toBe(false);
    expect(execute).toHaveBeenCalledTimes(1); // container lock only, no camp-item lock
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("skips the write for a camp slug whose item was deleted", async () => {
    const execute = campTx([]);
    const written = await placePackingItem("user-1", { slug: CAMP_SLUG, containerId: "bag-1", year: 2026 });
    expect(written).toBe(false);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("does not take the camp lock for a non-camp slug", async () => {
    const execute = campTx([]);
    await placePackingItem("user-1", { slug: "water/bottle", containerId: "bag-1", year: 2026 });
    expect(execute).toHaveBeenCalledTimes(2); // container lock, then the per-year packing lock
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
  });

  it("rejects a container the caller does not own", async () => {
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute: vi.fn(async () => []),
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

  const UPPER_CAMP_SLUG = CAMP_SLUG.toUpperCase().replace("CAMP:", "camp:");

  function unpackTx(opts: { deleted: unknown[]; itemRows: unknown[] }) {
    const execute = vi.fn(async () => []);
    const deleteWhere = vi.fn();
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        execute,
        select: () => ({
          from: () => ({ where: () => ({ limit: () => Promise.resolve(opts.itemRows) }) }),
        }),
        delete: () => ({
          where: (...a: unknown[]) => {
            deleteWhere(...a);
            return { returning: () => Promise.resolve(opts.deleted) };
          },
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
    return execute;
  }

  it("unpack canonicalizes an uppercase camp slug and takes the camp lock", async () => {
    const execute = unpackTx({ deleted: [{ id: "p1" }], itemRows: [{ id: "x" }] });
    const ok = await unpackPackingItem("user-1", { slug: UPPER_CAMP_SLUG, year: 2026 });
    expect(ok).toBe(true);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ slug: CAMP_SLUG, status: "have" }));
  });

  it("unpack returns false for a malformed camp slug without opening a transaction", async () => {
    unpackTx({ deleted: [{ id: "p1" }], itemRows: [] });
    expect(await unpackPackingItem("user-1", { slug: "camp:nope", year: 2026 })).toBe(false);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("unpack removes the placement but does not recreate status for a deleted camp item", async () => {
    unpackTx({ deleted: [{ id: "p1" }], itemRows: [] });
    expect(await unpackPackingItem("user-1", { slug: CAMP_SLUG, year: 2026 })).toBe(true);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  describe("deleteContainer", () => {
    const slugA = "camp:aaaaaaaa-1111-4111-8111-111111111111";
    const slugB = "camp:bbbbbbbb-1111-4111-8111-111111111111";

    // Records the order of lock statements; select order: 0 placements, 1 live(A), 2 live(B).
    // The locked re-read of placements and the status row lock go through tx.execute.
    function deleteTx(opts: { first: unknown[]; second: unknown[]; live: unknown[][] }) {
      const events: string[] = [];
      const execute = vi.fn(async (q: unknown) => {
        const text = JSON.stringify(q);
        if (text.includes("containers")) {
          events.push(text.includes("for update") ? "container:update" : "container:other");
          return [{ id: "c1" }];
        }
        if (text.includes("packing_item_placements")) {
          events.push("lock-placements");
          return opts.second;
        }
        if (text.includes("packing_item_status")) {
          events.push("lock-status");
          return [];
        }
        events.push("item");
        return [];
      });
      let liveReads = 0;
      mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          execute,
          select: (fields: Record<string, unknown>) => ({
            from: () => ({
              where: () => {
                if ("year" in fields) {
                  events.push("read-placements");
                  return Promise.resolve(opts.first);
                }
                return { limit: () => Promise.resolve(opts.live[liveReads++] ?? []) };
              },
            }),
          }),
          insert: () => ({
            values: (v: unknown) => {
              mockInsertValues(v);
              return { onConflictDoUpdate: mockOnConflictDoUpdate };
            },
          }),
          delete: () => ({ where: () => Promise.resolve() }),
        };
        return fn(tx);
      });
      return { execute, events };
    }

    beforeEach(() => {
      mockTransaction.mockReset();
      mockInsertValues.mockClear();
    });

    it("row-locks placements then status after the advisory locks and before restoring status", async () => {
      const rows = [
        { slug: slugB, year: 2026 },
        { slug: slugA, year: 2026 },
      ];
      const { events } = deleteTx({ first: rows, second: rows, live: [[{ id: "a" }], [{ id: "b" }]] });
      expect(await deleteContainer("user-1", "c1")).toBe(true);
      expect(events).toEqual(["container:update", "read-placements", "item", "item", "lock-placements", "lock-status"]);
      // status restore (insert) happens only after both row-lock queries
      expect(mockInsertValues).toHaveBeenCalledTimes(1);
    });

    it("returns false without reading placements when the container is not owned", async () => {
      mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ execute: vi.fn(async () => []) }),
      );
      expect(await deleteContainer("user-1", "foreign")).toBe(false);
    });

    it("locks and restores canonical slugs for legacy mixed-case placements, skipping gone items", async () => {
      const upperA = `camp:${slugA.slice(5).toUpperCase()}`;
      const first = [
        { slug: slugB, year: 2026 },
        { slug: upperA, year: 2026 },
        { slug: "water/bottle", year: 2026 },
      ];
      // slugA live, slugB gone
      const { execute } = deleteTx({ first, second: first, live: [[{ id: "a" }], []] });
      expect(await deleteContainer("user-1", "c1")).toBe(true);
      expect(execute).toHaveBeenCalledTimes(5); // container + two camp item locks + placement and status row locks
      const restored = ((mockInsertValues.mock.calls[0]?.[0] ?? []) as { slug: string }[]).map((r) => r.slug);
      expect(restored).toEqual([slugA, "water/bottle"]);
    });

    it("locks status rows and restores a non-camp slug too", async () => {
      const rows = [{ slug: "water/bottle", year: 2026 }];
      const { events } = deleteTx({ first: rows, second: rows, live: [] });
      expect(await deleteContainer("user-1", "c1")).toBe(true);
      expect(events).toEqual(["container:update", "read-placements", "lock-placements", "lock-status"]);
      expect(mockInsertValues).toHaveBeenCalledTimes(1);
    });

    it("keeps `packed` for a non-camp item concurrently re-placed elsewhere", async () => {
      const first = [{ slug: "water/bottle", year: 2026 }];
      const { events } = deleteTx({ first, second: [], live: [] }); // moved out before the row lock
      expect(await deleteContainer("user-1", "c1")).toBe(true);
      expect(events).toEqual(["container:update", "read-placements", "lock-placements"]);
      expect(mockInsertValues).not.toHaveBeenCalled();
    });

    it("does not restore an item moved out between the first read and the item locks", async () => {
      const first = [
        { slug: slugA, year: 2026 },
        { slug: slugB, year: 2026 },
      ];
      const second = [{ slug: slugB, year: 2026 }]; // slugA moved to another container meanwhile
      deleteTx({ first, second, live: [[{ id: "a" }], [{ id: "b" }]] });
      expect(await deleteContainer("user-1", "c1")).toBe(true);
      const restored = ((mockInsertValues.mock.calls[0]?.[0] ?? []) as { slug: string }[]).map((r) => r.slug);
      expect(restored).toEqual([slugB]);
    });
  });
});
