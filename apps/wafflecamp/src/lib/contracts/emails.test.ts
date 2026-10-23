import { describe, expect, it } from "vitest";

import {
  APPLICATION_EMAIL_TYPES,
  DEFAULT_EMAIL_FROM,
  DEFAULT_EMAIL_FROM_NAME,
  EMAIL_TYPES,
  type EmailType,
  getDefaultFrom,
  isEmailType,
  PAYMENT_EMAIL_TYPES,
  requireEmailType,
  SHIFT_EMAIL_TYPES,
} from "./emails";

describe("emails contract", () => {
  describe("constants", () => {
    it("exports default from address and name", () => {
      expect(DEFAULT_EMAIL_FROM).toBe("info@wafflecamp.com");
      expect(DEFAULT_EMAIL_FROM_NAME).toBe("Rowan from Waffles & House");
    });

    it("getDefaultFrom formats name and email", () => {
      const origFrom = process.env.EMAIL_FROM;
      const origName = process.env.EMAIL_FROM_NAME;
      try {
        delete process.env.EMAIL_FROM;
        delete process.env.EMAIL_FROM_NAME;
        expect(getDefaultFrom()).toBe("Rowan from Waffles & House <info@wafflecamp.com>");
      } finally {
        if (origFrom !== undefined) process.env.EMAIL_FROM = origFrom;
        if (origName !== undefined) process.env.EMAIL_FROM_NAME = origName;
      }
    });

    it("getDefaultFrom honors env var overrides", () => {
      const origFrom = process.env.EMAIL_FROM;
      const origName = process.env.EMAIL_FROM_NAME;
      try {
        process.env.EMAIL_FROM = "custom@example.com";
        process.env.EMAIL_FROM_NAME = "Custom Name";
        expect(getDefaultFrom()).toBe("Custom Name <custom@example.com>");
      } finally {
        if (origFrom === undefined) delete process.env.EMAIL_FROM;
        else process.env.EMAIL_FROM = origFrom;
        if (origName === undefined) delete process.env.EMAIL_FROM_NAME;
        else process.env.EMAIL_FROM_NAME = origName;
      }
    });

    it("includes all expected email types", () => {
      expect(EMAIL_TYPES).toContain("application_received");
      expect(EMAIL_TYPES).toContain("application_approved");
      expect(EMAIL_TYPES).toContain("interview_invite");
      expect(EMAIL_TYPES).toContain("payment_confirmation");
      expect(EMAIL_TYPES).toContain("shift_assignment_notification");
      expect(EMAIL_TYPES).toContain("kitchen_briefing");
      expect(EMAIL_TYPES).toContain("support_request");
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
