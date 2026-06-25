import type { Tx } from "@playa-os/db";
import { describe, expect, it, vi } from "vitest";

import { loadLookup, recordMappings } from "./migration-id-map";

/** A minimal chainable stand-in for a Drizzle transaction. */
function makeTx(selectRows: { sourceUuid: string; targetId: string }[] = []) {
  const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn().mockReturnValue({ onConflictDoNothing });
  const insert = vi.fn().mockReturnValue({ values });
  const where = vi.fn().mockResolvedValue(selectRows);
  const from = vi.fn().mockReturnValue({ where });
  const select = vi.fn().mockReturnValue({ from });
  const tx = { insert, select } as unknown as Tx;
  return { tx, insert, select, values, onConflictDoNothing, where };
}

describe("recordMappings", () => {
  it("inserts org-stamped rows with conflict-ignore on the source key", async () => {
    const m = makeTx();
    await recordMappings(m.tx, "org-1", [
      { sourceTable: "members", sourceUuid: "u1", targetId: "p1" },
      { sourceTable: "members", sourceUuid: "u2", targetId: "p2" },
    ]);

    expect(m.insert).toHaveBeenCalledOnce();
    expect(m.values).toHaveBeenCalledWith([
      { orgId: "org-1", sourceTable: "members", sourceUuid: "u1", targetId: "p1" },
      { orgId: "org-1", sourceTable: "members", sourceUuid: "u2", targetId: "p2" },
    ]);
    expect(m.onConflictDoNothing).toHaveBeenCalledOnce();
  });

  it("no-ops on an empty batch", async () => {
    const m = makeTx();
    await recordMappings(m.tx, "org-1", []);
    expect(m.insert).not.toHaveBeenCalled();
  });
});

describe("loadLookup", () => {
  it("builds a sourceUuid → targetId map for the org + table", async () => {
    const m = makeTx([
      { sourceUuid: "u1", targetId: "p1" },
      { sourceUuid: "u2", targetId: "p2" },
    ]);
    const map = await loadLookup(m.tx, "org-1", "members");

    expect(m.select).toHaveBeenCalledOnce();
    expect(map.size).toBe(2);
    expect(map.get("u1")).toBe("p1");
    expect(map.get("u2")).toBe("p2");
  });

  it("returns an empty map when nothing has been imported yet", async () => {
    const m = makeTx([]);
    const map = await loadLookup(m.tx, "org-1", "members");
    expect(map.size).toBe(0);
  });
});
