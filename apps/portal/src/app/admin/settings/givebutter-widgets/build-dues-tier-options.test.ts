import { describe, expect, it } from "vitest";

import type { DuesTierInfo } from "@/lib/content";

import { buildDuesTierOptions } from "./build-dues-tier-options";

const tier = (id: string, name: string, amount: number): DuesTierInfo => ({
  id,
  name,
  amount,
  guideline: "",
  description: "",
});

describe("buildDuesTierOptions", () => {
  it("returns an empty array when no tiers are configured", () => {
    expect(buildDuesTierOptions([])).toEqual([]);
  });

  it("maps each canonical tier to its widget key with real name + amount, plus a default fallback", () => {
    const options = buildDuesTierOptions([tier("base", "Base Dues", 995), tier("standard", "Standard Dues", 1747)]);

    expect(options).toEqual([
      { key: "base", label: "Base Dues ($995)" },
      { key: "standard", label: "Standard Dues ($1,747)" },
      { key: "default", label: "Default (fallback)" },
    ]);
  });

  it("collapses non-canonical tier slugs to the 'default' key (matching getDuesTierKey)", () => {
    const options = buildDuesTierOptions([tier("custom_tier", "Custom Tier", 500)]);

    // A custom slug resolves to "default" at runtime, so it must list under "default".
    expect(options).toEqual([{ key: "default", label: "Custom Tier ($500)" }]);
  });

  it("does not duplicate the default key when a tier already maps to it", () => {
    const options = buildDuesTierOptions([
      tier("base", "Base Dues", 995),
      tier("first_custom", "First Custom", 100),
      tier("second_custom", "Second Custom", 200),
    ]);

    const defaultOptions = options.filter((o) => o.key === "default");
    expect(defaultOptions).toHaveLength(1);
    // First tier mapping to "default" wins.
    expect(defaultOptions[0]).toEqual({ key: "default", label: "First Custom ($100)" });
  });
});
