import { describe, expect, it, vi } from "vitest";

import { canonicalPackingSlug, lockLiveCampItem, packingCampItemLockKey } from "./packing-camp-lock";

const ID = "11111111-1111-4111-8111-111111111111";

describe("canonicalPackingSlug", () => {
  it("lowercases a camp:<uuid> slug", () => {
    expect(canonicalPackingSlug(`camp:${ID.toUpperCase()}`)).toBe(`camp:${ID}`);
  });

  it("treats the camp: prefix case-insensitively", () => {
    expect(canonicalPackingSlug(`CAMP:${ID.toUpperCase()}`)).toBe(`camp:${ID}`);
    expect(canonicalPackingSlug("Camp:not-a-uuid")).toBeNull();
  });

  it("returns null for a malformed camp: slug", () => {
    expect(canonicalPackingSlug("camp:not-a-uuid")).toBeNull();
  });

  it("passes non-camp slugs through unchanged", () => {
    expect(canonicalPackingSlug("Shelter/Rebar-Caps")).toBe("Shelter/Rebar-Caps");
  });
});

describe("packingCampItemLockKey", () => {
  it("keeps camp:<uuid> keys global even when an org is passed", () => {
    expect(packingCampItemLockKey(`camp:${ID}`, "org-1")).toBe(`packing-camp-item:camp:${ID}`);
  });

  it("scopes override-slug keys by org", () => {
    expect(packingCampItemLockKey("shelter/rebar-caps", "org-1")).toBe("packing-camp-item:org-1:shelter/rebar-caps");
    expect(packingCampItemLockKey("shelter/rebar-caps", "org-2")).not.toBe(
      packingCampItemLockKey("shelter/rebar-caps", "org-1"),
    );
  });
});

describe("lockLiveCampItem", () => {
  function tx(rows: unknown[]) {
    const where = vi.fn(() => ({ limit: () => Promise.resolve(rows) }));
    return {
      execute: vi.fn(async () => []),
      select: () => ({ from: () => ({ where }) }),
      where,
    };
  }

  it("is live for a standalone camp item row", async () => {
    const t = tx([{ id: ID }]);
    expect(await lockLiveCampItem(t as never, `camp:${ID}`)).toBe(true);
  });

  it("is not live when the id matches no standalone row (e.g. a template-override row)", async () => {
    // The query filters overridesSlug IS NULL, so an override row yields no match.
    const t = tx([]);
    expect(await lockLiveCampItem(t as never, `camp:${ID}`)).toBe(false);
    expect(t.where).toHaveBeenCalledTimes(1);
  });

  it("does not lock or query for non-camp slugs", async () => {
    const t = tx([]);
    expect(await lockLiveCampItem(t as never, "water/bottle")).toBe(true);
    expect(t.execute).not.toHaveBeenCalled();
  });
});
