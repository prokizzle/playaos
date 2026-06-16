import { describe, expect, it } from "vitest";

import { DUES_PERK_ICON_NAMES, DUES_PERKS_CONTENT_KEY } from "./dues-perks";

describe("dues-perks contract", () => {
  it("exposes the content key", () => {
    expect(DUES_PERKS_CONTENT_KEY).toBe("dues_perks");
  });

  it("has a non-empty, unique, closed icon name set", () => {
    expect(DUES_PERK_ICON_NAMES.length).toBeGreaterThan(0);
    expect(new Set(DUES_PERK_ICON_NAMES).size).toBe(DUES_PERK_ICON_NAMES.length);
    expect(DUES_PERK_ICON_NAMES).toContain("CircleCheck");
  });
});
