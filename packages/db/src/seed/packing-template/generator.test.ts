import { describe, expect, it } from "vitest";

import { SHELTER_TYPES } from "../../schema/packing-template";
import { COMMUNITY_PACKING_LIST } from "./community-source";
import { generateCommunityTemplateRows, generateTemplateRows, slugify } from "./generator";

const rows = generateTemplateRows();

describe("slugify", () => {
  it("produces a stable two-segment ascii slug", () => {
    expect(slugify("Shelter & Setup", "Rebar caps or tennis balls")).toBe("shelter-setup/rebar-caps-or-tennis-balls");
  });

  it("collapses punctuation rather than emitting it", () => {
    expect(slugify("Water", "1.5 gal/person/day")).toBe("water/1-5-gal-person-day");
  });
});

describe("generateTemplateRows", () => {
  it("emits unique slugs", () => {
    // A duplicate slug silently collapses two items into one at insert time
    // (the unique constraint rejects it) or, worse, makes hides ambiguous.
    const slugs = rows.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("only uses shelter values the shelters table allows", () => {
    const allowed = new Set<string>(SHELTER_TYPES);
    for (const row of rows) {
      for (const shelter of row.shelters) expect(allowed.has(shelter)).toBe(true);
    }
  });

  it("cites every item that asserts a quantity or a spec", () => {
    // The rebuild's whole justification is that the previous list stated
    // uncited, sometimes contested, advice as fact.
    const numeric = rows.filter((r) => r.qty !== null || /\d/.test(r.notes ?? ""));
    const uncited = numeric.filter((r) => !r.source).map((r) => r.slug);
    expect(uncited).toEqual([]);
  });

  it("covers every official 'You Must Bring' obligation", () => {
    // Spot-check the load-bearing official items by slug so a regeneration that
    // drops one fails loudly.
    const slugs = new Set(rows.map((r) => r.slug));
    for (const required of [
      "water/water-1-5-gallons-per-person-per-day",
      "dust-weather/goggles",
      "dust-weather/particle-dust-mask",
      "health-safety/first-aid-kit",
      "shelter-setup/rebar-caps-or-tennis-balls",
    ]) {
      expect(slugs.has(required), `missing ${required}`).toBe(true);
    }
  });

  it("gives every shelter type at least one shelter-specific item", () => {
    for (const shelter of SHELTER_TYPES) {
      if (shelter === "other") continue; // "other" is a catch-all with no specific gear
      const hit = rows.some((r) => r.shelters.includes(shelter));
      expect(hit, `no items tagged for ${shelter}`).toBe(true);
    }
  });

  it("records both sides of contested advice instead of picking one", () => {
    const tarp = rows.find((r) => r.slug === "shelter-setup/under-tent-footprint");
    expect(tarp?.contested).toBeTruthy();
    expect(tarp?.contested).toMatch(/Surviving Burning Man/i);
  });

  it("tags every row as the curated source", () => {
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.sourceList === "curated")).toBe(true);
  });
});

describe("generateCommunityTemplateRows", () => {
  const communityCount = COMMUNITY_PACKING_LIST.reduce((n, c) => n + c.items.length, 0);

  it("produces one row per item in COMMUNITY_PACKING_LIST, tagged as the community source", () => {
    const rows = generateCommunityTemplateRows();
    expect(rows.length).toBe(communityCount);
    expect(rows.every((r) => r.sourceList === "community")).toBe(true);
  });

  it("does not collide on sort order with curated rows", () => {
    const curatedMax = Math.max(...generateTemplateRows().map((r) => r.sortOrder));
    const communityMin = Math.min(...generateCommunityTemplateRows().map((r) => r.sortOrder));
    expect(communityMin).toBeGreaterThan(curatedMax);
  });

  it("does not reuse any curated slug", () => {
    // Slug is global identity across sources (ADR-071). A collision would make
    // ON CONFLICT (slug) DO UPDATE able to flip source_list and hide the curated
    // item from public/curated-only readers.
    const curated = new Set(generateTemplateRows().map((r) => r.slug));
    const overlap = generateCommunityTemplateRows()
      .map((r) => r.slug)
      .filter((slug) => curated.has(slug));
    expect(overlap).toEqual([]);
  });
});
