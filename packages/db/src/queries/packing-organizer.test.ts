import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectLimit = vi.fn();
const selectChain = {
  from: () => selectChain,
  where: () => selectChain,
  limit: (...args: unknown[]) => mockSelectLimit(...args),
};

const mockOnConflictDoUpdate = vi.fn(() => Promise.resolve());
const mockValues = vi.fn((...args: unknown[]) => {
  void args;
  return { onConflictDoUpdate: mockOnConflictDoUpdate };
});
const mockInsert = vi.fn((..._args: unknown[]) => ({ values: mockValues }));

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => selectChain,
    insert: (...args: unknown[]) => mockInsert(...args),
  },
}));

import { togglePersonalItemStatus } from "./packing-organizer";

describe("togglePersonalItemStatus", () => {
  beforeEach(() => {
    mockSelectLimit.mockReset();
    mockInsert.mockClear();
    mockValues.mockClear();
    mockOnConflictDoUpdate.mockClear();
  });

  it("upserts a packing_item_status row when the item belongs to the caller", async () => {
    mockSelectLimit.mockResolvedValue([{ id: "item-1" }]);

    await togglePersonalItemStatus("user-1", "item-1");

    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ supabaseUserId: "user-1", slug: "me:item-1", status: "have" }),
    );
    expect(mockOnConflictDoUpdate).toHaveBeenCalledTimes(1);
  });

  it("no-ops for an id that does not belong to the caller — no status row is written", async () => {
    // Mirrors the old UPDATE ... WHERE id = ? AND supabase_user_id = ?, which matched zero
    // rows (and wrote nothing) for a foreign or bogus id rather than throwing.
    mockSelectLimit.mockResolvedValue([]);

    await togglePersonalItemStatus("user-1", "someone-elses-item");

    expect(mockInsert).not.toHaveBeenCalled();
  });
});
