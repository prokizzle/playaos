import { describe, expect, it, vi } from "vitest";

import { type RunnerPorts, runMigration } from "./migration-runner";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

function fixture() {
  const sources: Record<string, Record<string, unknown>[]> = {
    pack_bins: [{ id: "bin", user_id: "member", name: "Empty too", year: 2024, transport_type: "shipping" }],
    pack_bin_items: [
      { id: "placement", bin_id: "bin", item_id: "item", year: 2024 },
      { id: "missing", bin_id: "bin", custom_item_id: "custom", year: 2024 },
    ],
    packing_list_items: [{ id: "item", slug: "shelter/tent" }],
    member_custom_packing_items: [{ id: "custom", user_id: "member" }],
  };
  const maps = new Map<string, Map<string, string>>([
    ["authuser:members", new Map([["member", "account"]])],
    ["packing_list_items", new Map([["item", "target-item"]])],
  ]);
  const writes: { table: string; rows: Record<string, unknown>[] }[] = [];
  const ports: RunnerPorts = {
    readSource: async (table) => sources[table] ?? [],
    loadLookup: async (key) => maps.get(key) ?? new Map(),
    writeRows: async () => {
      throw new Error("global writes must be atomic with maps");
    },
    provisionAuthUsers: async () => new Map(),
    resolvePackingItemSlug: async () => "shelter/tent",
    validatePackingOwner: vi.fn().mockResolvedValue(undefined),
    writeMappedRows: async (table, rows, key, entries) => {
      writes.push({ table, rows });
      maps.set(key, new Map(entries.map((entry) => [entry.sourceUuid, entry.targetId])));
      return entries.map((entry) => entry.targetId);
    },
  };
  const plan = {
    ...WAFW_DEFAULT_PLAN,
    tables: WAFW_DEFAULT_PLAN.tables.filter((t) => ["containers", "packing_item_placements"].includes(t.targetTable)),
  };
  return { ports, plan, writes, maps, sources };
}

describe("global packing import", () => {
  it("keeps names and years, uses durable auth identities, reports slug losses and reruns safely", async () => {
    const f = fixture();
    const result = await runMigration(f.plan, "org", f.ports);
    expect(result.tables).toHaveLength(2);
    // The placement whose item has no durable mapping is left for a re-run (22, #2512).
    expect(result.tables.map((t) => t.status)).toEqual(["done", "incomplete"]);
    expect(result.tables[1]).toMatchObject({
      notAttempted: { item_unmapped: 1 },
      incompleteReasons: ["item_unmapped"],
    });
    expect(f.writes[0]?.rows[0]).toMatchObject({ name: "Empty too", type: "other", supabase_user_id: "account" });
    expect(f.writes[0]?.rows[0]).not.toHaveProperty("org_id");
    expect(f.writes[0]?.rows[0]).not.toHaveProperty("year");
    expect(f.writes[1]?.rows[0]).toMatchObject({ slug: "shelter/tent", year: 2024, supabase_user_id: "account" });
    expect(result.tables[0]?.warnings?.join(" ")).toContain("empty");
    expect(result.tables[1]?.warnings?.join(" ")).toContain("missing");
    await runMigration(f.plan, "org", f.ports);
    expect(f.writes).toHaveLength(2);
  });
  it("never substitutes a profile id or unverified source owner for a missing durable auth identity", async () => {
    const f = fixture();
    f.maps.clear();
    const result = await runMigration(f.plan, "org", f.ports);
    expect(f.writes).toHaveLength(0);
    expect(result.tables[0]?.warnings?.join(" ")).toContain("bin");
  });
  it("fails visibly on invalid placement years and target ownership rejection", async () => {
    const f = fixture();
    f.sources.pack_bin_items[0].year = null;
    const result = await runMigration(f.plan, "org", f.ports);
    expect(result.tables[1]?.status).toBe("error");
    f.ports.validatePackingOwner = vi.fn().mockRejectedValue(new Error("Wrong owner"));
    f.maps.clear();
    f.maps.set("authuser:members", new Map([["member", "account"]]));
    const rejected = await runMigration(f.plan, "org", f.ports);
    expect(rejected.tables[0]?.error).toContain("Wrong owner");
  });
  it("imports genuinely empty bins and rejects conflicting placements without recording them", async () => {
    const f = fixture();
    f.sources.pack_bins.push({ id: "empty", user_id: "member", name: "Empty", year: 2023 });
    f.sources.pack_bin_items.push({ id: "duplicate", bin_id: "bin", item_id: "item", year: 2024 });
    const result = await runMigration(f.plan, "org", f.ports);
    expect(f.writes[0]?.rows).toHaveLength(2);
    expect(result.tables[1]?.status).toBe("error");
    expect(f.maps.has("pack_bin_items")).toBe(false);
  });
  it("does not map a failed atomic write and can retry the whole packing table", async () => {
    const f = fixture();
    const write = f.ports.writeMappedRows;
    f.ports.writeMappedRows = vi.fn().mockRejectedValueOnce(new Error("conflict"));
    await runMigration(f.plan, "org", f.ports);
    expect(f.maps.has("pack_bins")).toBe(false);
    f.ports.writeMappedRows = write;
    const result = await runMigration(f.plan, "org", f.ports);
    expect(result.tables.map((table) => table.status)).toEqual(["done", "incomplete"]);
  });
});
