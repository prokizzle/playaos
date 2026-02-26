import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { isNotificationCategory, NOTIFICATION_CATEGORIES, requireNotificationCategory } from "./notifications";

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
});
