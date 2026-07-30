import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  isNotificationCategory,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  notificationCategoryLabel,
  requireNotificationCategory,
} from "./notifications";

describe("Notification Contracts", () => {
  describe("NOTIFICATION_CATEGORIES", () => {
    it("contains expected categories", () => {
      expect(NOTIFICATION_CATEGORIES).toContain("application_received");
      expect(NOTIFICATION_CATEGORIES).toContain("payment_confirmation");
      expect(NOTIFICATION_CATEGORIES).toContain("shift_reminder");
      expect(NOTIFICATION_CATEGORIES).toContain("document_reminder");
      expect(NOTIFICATION_CATEGORIES).toContain("admin_broadcast");
    });

    it("has no duplicates", () => {
      const unique = new Set(NOTIFICATION_CATEGORIES);
      expect(unique.size).toBe(NOTIFICATION_CATEGORIES.length);
    });
  });

  describe("isNotificationCategory", () => {
    it("returns true for valid categories", () => {
      for (const category of NOTIFICATION_CATEGORIES) {
        expect(isNotificationCategory(category)).toBe(true);
      }
    });

    it("returns false for invalid categories", () => {
      expect(isNotificationCategory("invalid")).toBe(false);
      expect(isNotificationCategory("")).toBe(false);
      expect(isNotificationCategory("PAYMENT_CONFIRMATION")).toBe(false);
    });
  });

  describe("requireNotificationCategory", () => {
    it("does not throw for valid categories", () => {
      for (const category of NOTIFICATION_CATEGORIES) {
        expect(() => requireNotificationCategory(category)).not.toThrow();
      }
    });

    it("throws ContractError for invalid categories", () => {
      expect(() => requireNotificationCategory("invalid")).toThrow(ContractError);
      expect(() => requireNotificationCategory("")).toThrow(ContractError);
    });

    it("includes custom name in error message", () => {
      expect(() => requireNotificationCategory("bad", "push_type")).toThrow(/push_type/);
    });
  });

  // The member inbox renders from this map rather than hardcoding label strings (PLA-984),
  // the same way PLA-980 stopped that drift for application audit actions.
  describe("NOTIFICATION_CATEGORY_LABELS", () => {
    it("gives every category a non-empty label", () => {
      // Record<NotificationCategory, string> makes a MISSING key a compile error. This catches
      // what the type cannot: an empty string or whitespace placeholder.
      for (const category of NOTIFICATION_CATEGORIES) {
        expect(NOTIFICATION_CATEGORY_LABELS[category]?.trim(), `label for ${category}`).toBeTruthy();
      }
    });

    it("carries no labels for categories that no longer exist", () => {
      // The reverse direction the type cannot check: a renamed category leaves a dead label,
      // which is how the map drifts out of step with what senders actually write.
      const known = new Set<string>(NOTIFICATION_CATEGORIES);
      expect(Object.keys(NOTIFICATION_CATEGORY_LABELS).filter((k) => !known.has(k))).toEqual([]);
    });

    it("uses human-readable labels, not the raw enum value", () => {
      // A label left equal to its key would render "shift_reminder" in the member inbox.
      for (const category of NOTIFICATION_CATEGORIES) {
        expect(NOTIFICATION_CATEGORY_LABELS[category], `label for ${category}`).not.toBe(category);
      }
    });
  });

  describe("notificationCategoryLabel", () => {
    it("returns the mapped label for a known category", () => {
      expect(notificationCategoryLabel("shift_reminder")).toBe(NOTIFICATION_CATEGORY_LABELS.shift_reminder);
    });

    it("falls back to the raw value for an unknown category", () => {
      // notification_log.category is plain text with no CHECK constraint, so a row written
      // before a rename — or by a path that bypassed this contract — must still render.
      expect(notificationCategoryLabel("some_legacy_category")).toBe("some_legacy_category");
    });

    it("does not throw on an empty category", () => {
      expect(notificationCategoryLabel("")).toBe("");
    });
  });
});
