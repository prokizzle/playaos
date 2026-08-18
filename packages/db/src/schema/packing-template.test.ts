import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { packingItemPlacements, packingItemStatus, packingTemplateItems, SHELTER_TYPES } from "./packing-template";

describe("packing_template_items", () => {
  it("is global — it carries no org_id", () => {
    // The base layer is shared by every camp. An org_id here would silently
    // re-create the per-org copy this table exists to eliminate.
    const columns = getTableConfig(packingTemplateItems).columns.map((c) => c.name);
    expect(columns).not.toContain("org_id");
  });

  it("keys items by a unique slug, not only a uuid", () => {
    // Slug stability is what lets the base be regenerated without orphaning
    // hides, overrides, and status.
    const { uniqueConstraints } = getTableConfig(packingTemplateItems);
    const slugUnique = uniqueConstraints.some((u) => u.columns.map((c) => c.name).join(",") === "slug");
    expect(slugUnique).toBe(true);
  });

  it("constrains shelters to the shelters.shelter_type value set", () => {
    // Must stay in lockstep with shelters_shelter_type_check. A value here that the
    // shelters table rejects would tag items no member can ever match.
    expect([...SHELTER_TYPES].sort()).toEqual([
      "car",
      "hexayurt",
      "other",
      "rv",
      "shiftpod",
      "tent",
      "trailer",
      "truck",
      "van",
    ]);
  });
});

describe("packing_item_status", () => {
  it("is keyed by (supabase_user_id, slug, year)", () => {
    const { uniqueConstraints } = getTableConfig(packingItemStatus);
    const keys = uniqueConstraints.map((u) => u.columns.map((c) => c.name).join(","));
    expect(keys).toContain("supabase_user_id,slug,year");
  });

  it("stores per-user member_notes separately from item notes", () => {
    const columns = getTableConfig(packingItemStatus).columns.map((c) => c.name);
    expect(columns).toContain("member_notes");
  });
});

describe("packing_item_placements", () => {
  it("is keyed by (supabase_user_id, slug, year)", () => {
    const { uniqueConstraints } = getTableConfig(packingItemPlacements);
    const keys = uniqueConstraints.map((u) => u.columns.map((c) => c.name).join(","));
    expect(keys).toContain("supabase_user_id,slug,year");
  });
});
