import { describe, expect, it } from "vitest";

import type { TierOption } from "./build-dues-tier-options";
import { buildWidgetSections, type GivebutterWidgetRow } from "./build-widget-sections";

const row = (overrides: Partial<GivebutterWidgetRow>): GivebutterWidgetRow => ({
  id: "w1",
  category: "dues",
  tier_key: "base",
  widget_id: "abc123",
  label: null,
  is_active: true,
  year: 2026,
  ...overrides,
});

const duesOptions: TierOption[] = [
  { key: "base", label: "Base Dues ($995)" },
  { key: "default", label: "Default (fallback)" },
];

describe("buildWidgetSections", () => {
  it("builds the three fixed categories in order", () => {
    const sections = buildWidgetSections([], duesOptions);
    expect(sections.map((s) => s.category)).toEqual(["dues", "rv_addon", "donation"]);
  });

  it("passes the dues tier options through to the dues section", () => {
    const sections = buildWidgetSections([], duesOptions);
    expect(sections[0].tierOptions).toBe(duesOptions);
  });

  it("flags the dues zero state only when no dues tier options exist", () => {
    expect(buildWidgetSections([], []).find((s) => s.category === "dues")?.duesZeroState).toBe(true);
    expect(buildWidgetSections([], duesOptions).find((s) => s.category === "dues")?.duesZeroState).toBe(false);
  });

  it("never flags a zero state for non-dues categories", () => {
    const sections = buildWidgetSections([], []);
    expect(sections.find((s) => s.category === "rv_addon")?.duesZeroState).toBe(false);
    expect(sections.find((s) => s.category === "donation")?.duesZeroState).toBe(false);
  });

  it("groups rows by category and resolves each row's tier label from the options", () => {
    const widgets = [
      row({ id: "d1", category: "dues", tier_key: "base" }),
      row({ id: "r1", category: "rv_addon", tier_key: "30" }),
    ];
    const sections = buildWidgetSections(widgets, duesOptions);

    const dues = sections.find((s) => s.category === "dues");
    expect(dues?.rows).toEqual([{ ...widgets[0], tierLabel: "Base Dues ($995)" }]);

    const rv = sections.find((s) => s.category === "rv_addon");
    expect(rv?.rows[0]?.tierLabel).toBe("30 AMP");
  });

  it("falls back to the raw tier key when no option matches", () => {
    const widgets = [row({ id: "d1", category: "dues", tier_key: "unknown_key" })];
    const sections = buildWidgetSections(widgets, duesOptions);
    expect(sections.find((s) => s.category === "dues")?.rows[0]?.tierLabel).toBe("unknown_key");
  });

  it("collects the configured keys per category", () => {
    const widgets = [
      row({ id: "d1", category: "dues", tier_key: "base" }),
      row({ id: "d2", category: "dues", tier_key: "default" }),
    ];
    const dues = buildWidgetSections(widgets, duesOptions).find((s) => s.category === "dues");
    expect(dues?.configuredKeys).toEqual(new Set(["base", "default"]));
  });
});
