import { describe, expect, it } from "vitest";

import type { DuesTierInfo } from "@/lib/content";

import {
  type CommitmentDefRow,
  keyCommitmentValuesByName,
  narrowCommitmentDefs,
  resolveEffectiveSelectedTier,
} from "./derivations";

const row = (overrides: Partial<CommitmentDefRow> & { id: string; dataType: string }): CommitmentDefRow => ({
  name: overrides.name ?? overrides.id,
  displayName: overrides.displayName ?? overrides.id,
  eventId: overrides.eventId ?? null,
  description: overrides.description ?? null,
  minValue: overrides.minValue ?? null,
  maxValue: overrides.maxValue ?? null,
  ...overrides,
});

const tier = (id: string): DuesTierInfo => ({
  id,
  name: id,
  amount: 100,
  guideline: "",
  description: "",
});

describe("narrowCommitmentDefs", () => {
  it("keeps integer and boolean rows", () => {
    const defs = narrowCommitmentDefs([row({ id: "a", dataType: "integer" }), row({ id: "b", dataType: "boolean" })]);
    expect(defs.map((d) => d.id)).toEqual(["a", "b"]);
  });

  it("drops rows with any other dataType", () => {
    const defs = narrowCommitmentDefs([
      row({ id: "a", dataType: "integer" }),
      row({ id: "c", dataType: "text" }),
      row({ id: "d", dataType: "" }),
    ]);
    expect(defs.map((d) => d.id)).toEqual(["a"]);
  });

  it("returns empty for empty input", () => {
    expect(narrowCommitmentDefs([])).toEqual([]);
  });
});

describe("keyCommitmentValuesByName", () => {
  it("re-keys values by commitment name", () => {
    const defs = narrowCommitmentDefs([
      row({ id: "id-1", name: "nights", dataType: "integer" }),
      row({ id: "id-2", name: "lead", dataType: "boolean" }),
    ]);
    const byName = keyCommitmentValuesByName(defs, { "id-1": 3, "id-2": true });
    expect(byName).toEqual({ nights: 3, lead: true });
  });

  it("skips defs with no stored value", () => {
    const defs = narrowCommitmentDefs([row({ id: "id-1", name: "nights", dataType: "integer" })]);
    expect(keyCommitmentValuesByName(defs, {})).toEqual({});
  });
});

describe("resolveEffectiveSelectedTier", () => {
  const tiers = [tier("basic"), tier("plus")];

  it("returns the stored tier when active and not blocked", () => {
    expect(resolveEffectiveSelectedTier("basic", tiers, {})).toBe("basic");
  });

  it("returns null when stored tier is blocked", () => {
    expect(resolveEffectiveSelectedTier("basic", tiers, { basic: { reasons: ["x"] } })).toBeNull();
  });

  it("returns null when stored tier is no longer active", () => {
    expect(resolveEffectiveSelectedTier("gone", tiers, {})).toBeNull();
  });

  it("returns null when nothing is stored", () => {
    expect(resolveEffectiveSelectedTier(null, tiers, {})).toBeNull();
  });
});
