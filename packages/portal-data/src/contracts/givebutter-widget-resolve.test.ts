import { describe, expect, it } from "vitest";

import { DEFAULT_WIDGET_ID } from "./givebutter-widget-keys";
import {
  assertValidWidgetId,
  ensureResolvedWidgetId,
  resolveWidgetId,
  type WidgetConfig,
} from "./givebutter-widget-resolve";
import { ContractError } from "./index";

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

describe("Givebutter Widget Resolution", () => {
  describe("assertValidWidgetId", () => {
    it("accepts alphanumeric widget IDs", () => {
      expect(() => assertValidWidgetId("pd5yyj")).not.toThrow();
      expect(() => assertValidWidgetId("abc123")).not.toThrow();
      expect(() => assertValidWidgetId("A")).not.toThrow();
    });

    it("rejects empty widget IDs", () => {
      expect(() => assertValidWidgetId("")).toThrow(ContractError);
    });

    it("rejects non-alphanumeric widget IDs", () => {
      expect(() => assertValidWidgetId("abc-123")).toThrow(ContractError);
      expect(() => assertValidWidgetId("abc 123")).toThrow(ContractError);
      expect(() => assertValidWidgetId("abc_123")).toThrow(ContractError);
    });
  });

  describe("resolveWidgetId", () => {
    it("returns exact match when available", () => {
      const widgets = [
        makeWidget({ category: "dues", tier_key: "base", widget_id: "baseWidget" }),
        makeWidget({ category: "dues", tier_key: "default", widget_id: "fallbackWidget" }),
      ];
      expect(resolveWidgetId(widgets, "dues", "base")).toBe("baseWidget");
    });

    it("falls back to default key when no exact match", () => {
      const widgets = [makeWidget({ category: "dues", tier_key: "default", widget_id: "fallbackWidget" })];
      expect(resolveWidgetId(widgets, "dues", "patron")).toBe("fallbackWidget");
    });

    it("returns null when no config exists", () => {
      expect(resolveWidgetId([], "dues", "base")).toBeNull();
    });

    it("skips inactive widgets", () => {
      const widgets = [
        makeWidget({ category: "dues", tier_key: "base", widget_id: "inactive", is_active: false }),
        makeWidget({ category: "dues", tier_key: "default", widget_id: "fallbackWidget" }),
      ];
      expect(resolveWidgetId(widgets, "dues", "base")).toBe("fallbackWidget");
    });

    it("resolves rv_addon with 'all' fallback", () => {
      const widgets = [makeWidget({ category: "rv_addon", tier_key: "all", widget_id: "rvAll" })];
      expect(resolveWidgetId(widgets, "rv_addon", "30")).toBe("rvAll");
    });

    it("resolves rv_addon with exact amperage match", () => {
      const widgets = [
        makeWidget({ category: "rv_addon", tier_key: "30", widget_id: "rv30" }),
        makeWidget({ category: "rv_addon", tier_key: "50", widget_id: "rv50" }),
        makeWidget({ category: "rv_addon", tier_key: "all", widget_id: "rvAll" }),
      ];
      expect(resolveWidgetId(widgets, "rv_addon", "30")).toBe("rv30");
      expect(resolveWidgetId(widgets, "rv_addon", "50")).toBe("rv50");
    });

    it("resolves donation category", () => {
      const widgets = [makeWidget({ category: "donation", tier_key: "default", widget_id: "donateWidget" })];
      expect(resolveWidgetId(widgets, "donation", "default")).toBe("donateWidget");
    });

    it("does not match across categories", () => {
      const widgets = [makeWidget({ category: "rv_addon", tier_key: "default", widget_id: "wrong" })];
      expect(resolveWidgetId(widgets, "dues", "default")).toBeNull();
    });
  });

  describe("ensureResolvedWidgetId", () => {
    it("does not throw for alphanumeric IDs", () => {
      expect(() => ensureResolvedWidgetId("pd5yyj")).not.toThrow();
      expect(() => ensureResolvedWidgetId(DEFAULT_WIDGET_ID)).not.toThrow();
    });

    it("throws for non-alphanumeric IDs", () => {
      expect(() => ensureResolvedWidgetId("bad-id")).toThrow(ContractError);
      expect(() => ensureResolvedWidgetId("")).toThrow(ContractError);
    });
  });

  describe("resolveWidgetId snapshots", () => {
    it("resolveWidgetId — snapshot with realistic widget config", () => {
      const widgets: WidgetConfig[] = [
        makeWidget({ category: "dues", tier_key: "base", widget_id: "widget1" }),
        makeWidget({ category: "dues", tier_key: "default", widget_id: "widgetdefault" }),
        makeWidget({ category: "rv_addon", tier_key: "30", widget_id: "rv30widget" }),
      ];

      expect(resolveWidgetId(widgets, "dues", "base")).toMatchInlineSnapshot(`"widget1"`);
      expect(resolveWidgetId(widgets, "dues", "standard")).toMatchInlineSnapshot(`"widgetdefault"`);
      expect(resolveWidgetId(widgets, "rv_addon", "30")).toMatchInlineSnapshot(`"rv30widget"`);
      expect(resolveWidgetId([], "donation", "default")).toBeNull();
    });
  });
});
