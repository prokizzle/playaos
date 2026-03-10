import { describe, expect, it } from "vitest";

import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  DEFAULT_WIDGET_ID,
  DONATION_TIER_KEYS,
  DUES_TIER_KEYS,
  ensureResolvedWidgetId,
  FALLBACK_TIER_KEYS,
  getDuesTierKey,
  getRvAddonTierKey,
  RV_ADDON_TIER_KEYS,
  resolveWidgetId,
  VALID_TIER_KEYS,
  WIDGET_CATEGORIES,
  type WidgetConfig,
} from "./givebutter-widgets";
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

describe("Givebutter Widget Contracts", () => {
  describe("assertValidWidgetCategory", () => {
    it("accepts all valid categories", () => {
      for (const cat of WIDGET_CATEGORIES) {
        expect(() => assertValidWidgetCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid categories", () => {
      expect(() => assertValidWidgetCategory("invalid")).toThrow(ContractError);
      expect(() => assertValidWidgetCategory("")).toThrow(ContractError);
      expect(() => assertValidWidgetCategory("DUES")).toThrow(ContractError);
    });
  });

  describe("assertValidTierKey", () => {
    it("accepts valid dues tier keys", () => {
      for (const key of DUES_TIER_KEYS) {
        expect(() => assertValidTierKey("dues", key)).not.toThrow();
      }
    });

    it("accepts valid rv_addon tier keys", () => {
      for (const key of RV_ADDON_TIER_KEYS) {
        expect(() => assertValidTierKey("rv_addon", key)).not.toThrow();
      }
    });

    it("accepts valid donation tier keys", () => {
      for (const key of DONATION_TIER_KEYS) {
        expect(() => assertValidTierKey("donation", key)).not.toThrow();
      }
    });

    it("rejects invalid tier keys for dues", () => {
      expect(() => assertValidTierKey("dues", "30")).toThrow(ContractError);
      expect(() => assertValidTierKey("dues", "invalid")).toThrow(ContractError);
    });

    it("rejects invalid tier keys for rv_addon", () => {
      expect(() => assertValidTierKey("rv_addon", "base")).toThrow(ContractError);
      expect(() => assertValidTierKey("rv_addon", "default")).toThrow(ContractError);
    });

    it("rejects invalid tier keys for donation", () => {
      expect(() => assertValidTierKey("donation", "base")).toThrow(ContractError);
      expect(() => assertValidTierKey("donation", "30")).toThrow(ContractError);
    });
  });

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

    it("falls back to hardcoded default when no config exists", () => {
      expect(resolveWidgetId([], "dues", "base")).toBe(DEFAULT_WIDGET_ID);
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
      expect(resolveWidgetId(widgets, "dues", "default")).toBe(DEFAULT_WIDGET_ID);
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

  describe("getDuesTierKey", () => {
    it("returns the tier when valid", () => {
      expect(getDuesTierKey("base")).toBe("base");
      expect(getDuesTierKey("standard")).toBe("standard");
      expect(getDuesTierKey("supporter")).toBe("supporter");
      expect(getDuesTierKey("patron")).toBe("patron");
    });

    it("returns 'default' for null", () => {
      expect(getDuesTierKey(null)).toBe("default");
    });

    it("returns 'default' for unknown values", () => {
      expect(getDuesTierKey("unknown")).toBe("default");
    });
  });

  describe("getRvAddonTierKey", () => {
    it("returns '30' for 30 amp", () => {
      expect(getRvAddonTierKey(30)).toBe("30");
    });

    it("returns '50' for 50 amp", () => {
      expect(getRvAddonTierKey(50)).toBe("50");
    });

    it("returns 'all' for null", () => {
      expect(getRvAddonTierKey(null)).toBe("all");
    });

    it("returns 'all' for unexpected values", () => {
      expect(getRvAddonTierKey(20)).toBe("all");
    });
  });

  describe("return value snapshots", () => {
    it("VALID_TIER_KEYS — locks in valid keys per category", () => {
      expect(VALID_TIER_KEYS).toMatchInlineSnapshot(`
        {
          "donation": [
            "default",
          ],
          "dues": [
            "base",
            "standard",
            "supporter",
            "patron",
            "default",
          ],
          "rv_addon": [
            "30",
            "50",
            "all",
          ],
        }
      `);
    });

    it("FALLBACK_TIER_KEYS — locks in fallback key constants", () => {
      expect(FALLBACK_TIER_KEYS).toMatchInlineSnapshot(`
        {
          "donation": "default",
          "dues": "default",
          "rv_addon": "all",
        }
      `);
    });

    it("getDuesTierKey — snapshot all meaningful inputs", () => {
      expect(getDuesTierKey("base")).toMatchInlineSnapshot(`"base"`);
      expect(getDuesTierKey("standard")).toMatchInlineSnapshot(`"standard"`);
      expect(getDuesTierKey(null)).toMatchInlineSnapshot(`"default"`);
      expect(getDuesTierKey("unknown")).toMatchInlineSnapshot(`"default"`);
    });

    it("getRvAddonTierKey — snapshot all inputs", () => {
      expect(getRvAddonTierKey(30)).toMatchInlineSnapshot(`"30"`);
      expect(getRvAddonTierKey(50)).toMatchInlineSnapshot(`"50"`);
      expect(getRvAddonTierKey(null)).toMatchInlineSnapshot(`"all"`);
    });

    it("resolveWidgetId — snapshot with realistic widget config", () => {
      const widgets: WidgetConfig[] = [
        makeWidget({ category: "dues", tier_key: "base", widget_id: "widget-1" }),
        makeWidget({ category: "dues", tier_key: "default", widget_id: "widget-default" }),
        makeWidget({ category: "rv_addon", tier_key: "30", widget_id: "rv-30-widget" }),
      ];

      expect(resolveWidgetId(widgets, "dues", "base")).toMatchInlineSnapshot(`"widget-1"`);
      expect(resolveWidgetId(widgets, "dues", "standard")).toMatchInlineSnapshot(`"widget-default"`);
      expect(resolveWidgetId(widgets, "rv_addon", "30")).toMatchInlineSnapshot(`"rv-30-widget"`);
      expect(resolveWidgetId([], "donation", "default")).toMatchInlineSnapshot(`"pd5yyj"`);
    });
  });

  describe("constants", () => {
    it("WIDGET_CATEGORIES contains expected values", () => {
      expect(WIDGET_CATEGORIES).toContain("dues");
      expect(WIDGET_CATEGORIES).toContain("rv_addon");
      expect(WIDGET_CATEGORIES).toContain("donation");
    });

    it("FALLBACK_TIER_KEYS maps correctly", () => {
      expect(FALLBACK_TIER_KEYS.dues).toBe("default");
      expect(FALLBACK_TIER_KEYS.rv_addon).toBe("all");
      expect(FALLBACK_TIER_KEYS.donation).toBe("default");
    });

    it("DEFAULT_WIDGET_ID is the existing hardcoded ID", () => {
      expect(DEFAULT_WIDGET_ID).toBe("pd5yyj");
    });
  });
});
