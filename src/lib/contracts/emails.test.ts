import { describe, expect, it } from "vitest";

import {
  APPLICATION_EMAIL_TYPES,
  DEFAULT_EMAIL_FROM,
  DEFAULT_EMAIL_FROM_NAME,
  EMAIL_TYPES,
  type EmailType,
  isEmailType,
  PAYMENT_EMAIL_TYPES,
  requireEmailType,
  SHIFT_EMAIL_TYPES,
  TRANSACTIONAL_EMAIL_TYPES,
} from "./emails";

describe("emails contract", () => {
  describe("constants", () => {
    it("exports default from address and name", () => {
      expect(DEFAULT_EMAIL_FROM).toBe("noreply@example.com");
      expect(DEFAULT_EMAIL_FROM_NAME).toBe("Camp");
    });

    it("includes all expected email types", () => {
      expect(EMAIL_TYPES).toContain("application_received");
      expect(EMAIL_TYPES).toContain("application_approved");
      expect(EMAIL_TYPES).toContain("interview_invite");
      expect(EMAIL_TYPES).toContain("payment_confirmation");
      expect(EMAIL_TYPES).toContain("shift_assignment_notification");
      expect(EMAIL_TYPES).toContain("kitchen_briefing");
    });

    it("TRANSACTIONAL_EMAIL_TYPES only includes types sent by the app", () => {
      expect(TRANSACTIONAL_EMAIL_TYPES).toContain("application_received");
      expect(TRANSACTIONAL_EMAIL_TYPES).toContain("payment_confirmation");
      expect(TRANSACTIONAL_EMAIL_TYPES).toContain("donation_thanks");
      expect(TRANSACTIONAL_EMAIL_TYPES).not.toContain("broadcast");
      expect(TRANSACTIONAL_EMAIL_TYPES).not.toContain("payment_reminder");
      expect(TRANSACTIONAL_EMAIL_TYPES).not.toContain("kitchen_briefing");
    });
  });

  describe("isEmailType", () => {
    it("returns true for valid types", () => {
      expect(isEmailType("application_received")).toBe(true);
      expect(isEmailType("interview_reply_forward")).toBe(true);
    });

    it("returns false for invalid strings", () => {
      expect(isEmailType("unknown_type")).toBe(false);
      expect(isEmailType("")).toBe(false);
      expect(isEmailType("application_approved ")).toBe(false);
    });
  });

  describe("requireEmailType", () => {
    it("does not throw for valid type", () => {
      requireEmailType("payment_reminder");
    });

    it("throws for invalid type", () => {
      expect(() => requireEmailType("invalid")).toThrow(/emailType must be one of/);
    });
  });

  describe("categories", () => {
    it("APPLICATION_EMAIL_TYPES includes application and interview types", () => {
      expect(APPLICATION_EMAIL_TYPES).toContain("application_received");
      expect(APPLICATION_EMAIL_TYPES).toContain("interview_confirmation");
    });

    it("PAYMENT_EMAIL_TYPES includes payment types", () => {
      expect(PAYMENT_EMAIL_TYPES).toContain("payment_confirmation");
      expect(PAYMENT_EMAIL_TYPES).toContain("payment_reminder");
    });

    it("SHIFT_EMAIL_TYPES includes shift types", () => {
      expect(SHIFT_EMAIL_TYPES).toContain("shift_reminder");
      expect(SHIFT_EMAIL_TYPES).toContain("shift_assignment_notification");
    });
  });

  describe("EmailType type", () => {
    it("allows only valid type values when used", () => {
      const valid: EmailType = "application_received";
      expect(valid).toBe("application_received");
    });
  });
});
