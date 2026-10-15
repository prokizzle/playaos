import { describe, expect, it, vi } from "vitest";

import { type RunnerPorts, runMigration, type TargetRow } from "./migration-runner";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

function fixture() {
  const source: Record<string, TargetRow[]> = {
    member_custom_packing_items: [
      {
        id: "custom",
        user_id: "member",
        name: "My cup",
        category_id: "category",
        notes: "Blue",
        priority: "must",
        cost: "$5",
        year: 2024,
        status: "packed",
      },
    ],
    member_packing_items: [
      {
        id: "status",
        user_id: "member",
        item_id: "camp-item",
        status: "review",
        member_notes: "Check first",
        year: 2023,
      },
    ],
    packing_list_categories: [{ id: "category", name: "Kitchen" }],
    packing_list_items: [{ id: "camp-item", name: "Stove" }],
    pack_bins: [{ id: "bin", user_id: "member", name: "Box", year: 2024 }],
    pack_bin_items: [{ id: "placement", bin_id: "bin", custom_item_id: "custom", year: 2024 }],
  };
  const maps = new Map<string, Map<string, string>>([
    ["authuser:members", new Map([["member", "account"]])],
    ["packing_list_items", new Map([["camp-item", "imported-camp"]])],
  ]);
  const writes: { table: string; rows: TargetRow[] }[] = [];
  const ports: RunnerPorts = {
    readSource: async (table) => source[table] ?? [],
    loadLookup: async (key) => maps.get(key) ?? new Map(),
    recordMappings: async () => undefined,
    writeRows: async () => [],
    provisionAuthUsers: async () => new Map(),
    validatePackingOwner: vi.fn().mockResolvedValue(undefined),
    resolvePackingItemSlug: async (kind, targetId) => `${kind === "personal" ? "me" : "camp"}:${targetId}`,
    writeMappedRows: async (table, rows, key, entries) => {
      writes.push({ table, rows });
      const lookup = maps.get(key) ?? new Map();
      for (const entry of entries) lookup.set(entry.sourceUuid, entry.targetId);
      maps.set(key, lookup);
      return entries.map((entry) => entry.targetId);
    },
  };
  const plan = {
    ...WAFW_DEFAULT_PLAN,
    tables: WAFW_DEFAULT_PLAN.tables.filter((t) =>
      ["personal_items", "packing_item_status", "containers", "packing_item_placements"].includes(t.targetTable),
    ),
  };
  return { source, ports, writes, maps, plan };
}
describe("canonical personal packing import", () => {
  it("imports personal items, both status sources and custom placements through durable canonical identities", async () => {
    const f = fixture();
    const result = await runMigration(f.plan, "org", f.ports);
    expect(result.tables).toHaveLength(5);
    expect(result.tables.every((t) => t.status === "done")).toBe(true);
    const personalId = f.maps.get("member_custom_packing_items")?.get("custom");
    expect(personalId).toBeTruthy();
    expect(f.writes.find((w) => w.table === "personal_items")?.rows[0]).toMatchObject({
      name: "My cup",
      category: "Kitchen",
      supabase_user_id: "account",
    });
    expect(f.writes.find((w) => w.table === "personal_items")?.rows[0].notes).toContain("$5");
    expect(f.writes.filter((w) => w.table === "packing_item_status").flatMap((w) => w.rows)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: `me:${personalId}`, year: 2024, status: "packed" }),
        expect.objectContaining({
          slug: "camp:imported-camp",
          year: 2023,
          status: "need",
          member_notes: "Not yet reviewed (imported from Waffles).\n\nCheck first",
        }),
      ]),
    );
    expect(f.writes.find((w) => w.table === "packing_item_placements")?.rows[0]).toMatchObject({
      slug: `me:${personalId}`,
      year: 2024,
    });
    const count = f.writes.length;
    await runMigration(f.plan, "org", f.ports);
    expect(f.writes).toHaveLength(count);
  });
  it.each([
    null,
    "Decide whether to bring this",
    "A long original note fills the first line.\nAnother original line.\nMore details to keep.",
  ])("keeps undecided progress visible when original notes are %s", async (notes) => {
    const f = fixture();
    f.source.member_packing_items[0].member_notes = notes;
    const result = await runMigration(f.plan, "org", f.ports);
    expect(result.tables.every((table) => table.status === "done")).toBe(true);
    const status = f.writes
      .filter((write) => write.table === "packing_item_status")
      .flatMap((write) => write.rows)
      .find((row) => row.slug === "camp:imported-camp");
    expect(status).toMatchObject({
      status: "need",
      member_notes: ["Not yet reviewed (imported from Waffles).", notes].filter(Boolean).join("\n\n"),
    });
    const count = f.writes.length;
    await runMigration(f.plan, "org", f.ports);
    expect(f.writes).toHaveLength(count);
  });
  it("reports missing owner and cannot attach a custom item belonging to someone else", async () => {
    const f = fixture();
    f.maps.delete("authuser:members");
    const missing = await runMigration(f.plan, "org", f.ports);
    expect(f.writes).toHaveLength(0);
    expect(missing.tables[0]?.warnings?.join(" ")).toContain("custom");
    const other = fixture();
    other.source.member_custom_packing_items[0].user_id = "another-member";
    const result = await runMigration(other.plan, "org", other.ports);
    expect(result.tables.find((t) => t.targetTable === "packing_item_placements")?.status).toBe("error");
  });
  it("uses canonical target override slugs, never a source slug or name guess", async () => {
    const f = fixture();
    f.source.packing_list_items[0].slug = "fake-source-slug";
    f.ports.resolvePackingItemSlug = async (kind, id) => (kind === "camp" ? "shelter/stove" : `me:${id}`);
    await runMigration(f.plan, "org", f.ports);
    expect(f.writes.filter((w) => w.table === "packing_item_status").flatMap((w) => w.rows)).toEqual(
      expect.arrayContaining([expect.objectContaining({ slug: "shelter/stove" })]),
    );
  });
});
