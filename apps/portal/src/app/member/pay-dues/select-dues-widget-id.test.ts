import type { WidgetConfig } from "@playa-os/portal-data/contracts";
import { describe, expect, it } from "vitest";

import type { DuesTier } from "@/lib/content";

import { selectDuesWidgetId } from "./select-dues-widget-id";

const makeWidget = (overrides: Partial<WidgetConfig> = {}): WidgetConfig => ({
  id: "test-uuid",
  category: "dues",
  tier_key: "default",
  widget_id: "abc123",
  label: null,
  is_active: true,
  year: 2026,
  ...overrides,
});

describe("selectDuesWidgetId", () => {
  it("returns the resolved id for a configured tier", () => {
    const widgets = [
      makeWidget({ tier_key: "base", widget_id: "baseWidget" }),
      makeWidget({ tier_key: "default", widget_id: "fallbackWidget" }),
    ];
    expect(selectDuesWidgetId(widgets, "base" as DuesTier)).toBe("baseWidget");
  });

  it("returns null when no widget is configured", () => {
    expect(selectDuesWidgetId([], "base" as DuesTier)).toBeNull();
  });

  it("maps a null tier to the default key path", () => {
    // getDuesTierKey(null) === "default", so a default-keyed widget resolves.
    const widgets = [makeWidget({ tier_key: "default", widget_id: "fallbackWidget" })];
    expect(selectDuesWidgetId(widgets, null)).toBe("fallbackWidget");
  });
});
