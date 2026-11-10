import { beforeEach, describe, expect, it, vi } from "vitest";

const { onConflictDoUpdate, values, insert } = vi.hoisted(() => {
  const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn((_rows: unknown[]) => ({ onConflictDoUpdate }));
  const insert = vi.fn(() => ({ values }));
  return { onConflictDoUpdate, values, insert };
});

vi.mock("../../client", () => ({ dbAdmin: { insert } }));

import { seedPackingTemplate } from "./index";

describe("seedPackingTemplate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("upserts on slug rather than inserting duplicates", async () => {
    // Re-running the seeder after a content edit must update in place. A plain
    // insert would violate the slug unique constraint and abort the whole seed.
    await seedPackingTemplate();
    expect(insert).toHaveBeenCalledOnce();
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
    const arg = onConflictDoUpdate.mock.calls[0]?.[0] as {
      set: Record<string, unknown>;
      setWhere: unknown;
    };
    expect(Object.keys(arg.set)).toEqual(
      expect.arrayContaining(["category", "name", "notes", "shelters", "qty", "unit", "source", "contested"]),
    );
    expect(arg.setWhere).toBeTruthy();
  });

  it("passes every generated row in one statement", async () => {
    await seedPackingTemplate();
    const rows = values.mock.calls[0][0];
    expect(rows.length).toBeGreaterThan(20);
  });
});
