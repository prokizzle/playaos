import { describe, expect, it } from "vitest";

import {
  assertValidTierKey,
  assertValidWidgetCategory,
  DEFAULT_WIDGET_ID,
  DONATION_TIER_KEYS,
  DUES_TIER_KEYS,
  duesTierKeyFromFeeTierName,
  FALLBACK_TIER_KEYS,
  feeTierNameFromDuesTierKey,
  getDuesTierKey,
  getRvAddonTierKey,
  RV_ADDON_TIER_KEYS,
  VALID_TIER_KEYS,
  WIDGET_CATEGORIES,
} from "./givebutter-widget-keys";
import { ContractError } from "./index";

describe("Givebutter Widget Keys", () => {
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

    it("keys the base_dues fee tier on the member-facing `base` widget key", () => {
      expect(getDuesTierKey("base_dues")).toBe("base");
    });
  });

  describe("dues tier key ↔ fee tier name", () => {
    it("maps only the base tier between its key and its fee_tiers name", () => {
      expect(feeTierNameFromDuesTierKey("base")).toBe("base_dues");
      expect(feeTierNameFromDuesTierKey("base_dues")).toBe("base_dues");
      expect(feeTierNameFromDuesTierKey("supporter")).toBe("supporter");
      expect(duesTierKeyFromFeeTierName("base_dues")).toBe("base");
      expect(duesTierKeyFromFeeTierName("standard")).toBe("standard");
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
