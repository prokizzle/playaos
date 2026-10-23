import { describe, expect, it } from "vitest";

import {
  applicationSchema,
  getBirthdayParts,
  getBirthdayValue,
  step0Schema,
  step1Schema,
  step4Schema,
  step5Schema,
} from "./schemas";

describe("apply schemas", () => {
  describe("step0Schema", () => {
    it("passes when acknowledged_expectations is true", () => {
      const result = step0Schema.safeParse({ acknowledged_expectations: true });
      expect(result.success).toBe(true);
    });

    it("fails with custom error message when acknowledged_expectations is not true (line 6 errorMap branch)", () => {
      const result = step0Schema.safeParse({ acknowledged_expectations: false });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toBe("Please acknowledge the expectations to continue");
      }
    });
  });

  describe("step1Schema", () => {
    const VALID_STEP1 = {
      first_name: "Jane",
      last_name: "Doe",
      email: "jane@example.com",
      phone: "5551234567",
      birthday: "1995-06-15",
      hometown: "San Francisco, CA",
    };

    it("passes when name is not the placeholder 'New User'", () => {
      const result = step1Schema.safeParse(VALID_STEP1);
      expect(result.success).toBe(true);
    });

    it("passes with split birthday fields", () => {
      const result = step1Schema.safeParse({
        ...VALID_STEP1,
        birthday: "",
        birthday_month: "06",
        birthday_day: "15",
        birthday_year: "1995",
      });

      expect(result.success).toBe(true);
    });

    it("fails when split birthday fields do not form a real date", () => {
      const result = step1Schema.safeParse({
        ...VALID_STEP1,
        birthday: "",
        birthday_month: "02",
        birthday_day: "31",
        birthday_year: "1995",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.message === "Birthday must be a real date")).toBe(true);
      }
    });

    it("fails when split birthday fields are cleared despite a stale hidden birthday", () => {
      const result = step1Schema.safeParse({
        ...VALID_STEP1,
        birthday: "1995-06-15",
        birthday_month: "",
        birthday_day: "",
        birthday_year: "",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.message === "Birthday is required")).toBe(true);
      }
    });

    it("fails with custom message when name is placeholder 'New User' (line 22 true branch)", () => {
      const result = step1Schema.safeParse({ ...VALID_STEP1, first_name: "New", last_name: "User" });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toBe("Please enter your real name");
      }
    });

    it("is case-insensitive for placeholder check (e.g. 'NEW' 'USER')", () => {
      const result = step1Schema.safeParse({ ...VALID_STEP1, first_name: "NEW", last_name: "USER" });
      expect(result.success).toBe(false);
    });
  });

  describe("step4Schema", () => {
    it("passes when build_available is false", () => {
      const result = step4Schema.safeParse({
        build_available: false,
        strike_available: false,
      });
      expect(result.success).toBe(true);
    });

    it("passes when build_available is true and build_skills provided", () => {
      const result = step4Schema.safeParse({
        build_available: true,
        build_skills: "Carpentry",
        strike_available: false,
      });
      expect(result.success).toBe(true);
    });

    it("fails when build_available is true but build_skills missing", () => {
      const result = step4Schema.safeParse({
        build_available: true,
        strike_available: false,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.message === "Please tell us about your build skills")).toBe(true);
      }
    });

    it("passes when strike_available is true and strike_help provided", () => {
      const result = step4Schema.safeParse({
        build_available: false,
        strike_available: true,
        strike_help: "Teardown",
      });
      expect(result.success).toBe(true);
    });

    it("fails when strike_available is true but strike_help missing", () => {
      const result = step4Schema.safeParse({
        build_available: false,
        strike_available: true,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.message === "Please tell us how you can help with strike")).toBe(true);
      }
    });
  });

  describe("step5Schema", () => {
    it("passes when about_yourself has 50+ chars in each sub-field and agrees_to_principles is true", () => {
      const result = step5Schema.safeParse({
        about_yourself: `**Why Burning Man:** ${"A".repeat(50)}\n\n**What I'll bring:** ${"A".repeat(50)}`,
        agrees_to_principles: true,
      });
      expect(result.success).toBe(true);
    });

    it("fails when agrees_to_principles is false with 10 Principles message", () => {
      const result = step5Schema.safeParse({
        about_yourself: `**Why Burning Man:** ${"A".repeat(50)}\n\n**What I'll bring:** ${"A".repeat(50)}`,
        agrees_to_principles: false,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((i) => i.message === "You must agree to the 10 Principles")).toBe(true);
      }
    });

    it("fails when about_yourself is too short", () => {
      const result = step5Schema.safeParse({
        about_yourself: "Short",
        agrees_to_principles: true,
      });
      expect(result.success).toBe(false);
    });
  });

  describe("applicationSchema", () => {
    it("accepts valid full application shape", () => {
      const result = applicationSchema.safeParse({
        acknowledged_expectations: true,
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "5551234567",
        birthday: "1995-06-15",
        hometown: "San Francisco, CA",
        how_heard: "Friends",
        burning_man_before: "yes",
        shelter_type: "shiftpod_tent",
        ticket_status: "have_ticket",
        build_available: false,
        strike_available: false,
        about_yourself: `**Why Burning Man:** ${"A".repeat(50)}\n\n**What I'll bring:** ${"A".repeat(50)}`,
        agrees_to_principles: true,
      });
      expect(result.success).toBe(true);
    });
  });

  describe("getBirthdayValue", () => {
    it("normalizes split fields to YYYY-MM-DD", () => {
      expect(getBirthdayValue({ birthday_month: "6", birthday_day: "5", birthday_year: "1995" })).toBe("1995-06-05");
    });

    it("returns an empty string when split fields are missing", () => {
      expect(getBirthdayValue({ birthday_month: "6", birthday_day: "5" })).toBe("");
      expect(getBirthdayValue({ birthday_month: "", birthday_day: "", birthday_year: "" })).toBe("");
      expect(getBirthdayValue({})).toBe("");
    });

    it("returns an empty string when empty split fields override a stale hidden birthday", () => {
      expect(
        getBirthdayValue({
          birthday: "1990-12-25",
          birthday_month: "",
          birthday_day: "",
          birthday_year: "",
        }),
      ).toBe("");
    });

    it("prefers split fields over a valid legacy ISO birthday", () => {
      expect(
        getBirthdayValue({
          birthday: "1990-12-25",
          birthday_month: "6",
          birthday_day: "5",
          birthday_year: "1995",
        }),
      ).toBe("1995-06-05");
    });

    it("uses split fields when legacy birthday is malformed", () => {
      expect(
        getBirthdayValue({
          birthday: "12/25/1990",
          birthday_month: "6",
          birthday_day: "5",
          birthday_year: "1995",
        }),
      ).toBe("1995-06-05");
    });

    it("returns an empty string for two-digit years", () => {
      expect(getBirthdayValue({ birthday_month: "6", birthday_day: "5", birthday_year: "95" })).toBe("");
    });

    it("returns an empty string for invalid split dates", () => {
      expect(getBirthdayValue({ birthday_month: "02", birthday_day: "31", birthday_year: "1995" })).toBe("");
    });
  });

  describe("getBirthdayParts", () => {
    it("splits a valid ISO birthday into form fields", () => {
      expect(getBirthdayParts("1990-12-25")).toEqual({
        birthday_month: "12",
        birthday_day: "25",
        birthday_year: "1990",
      });
    });

    it("returns empty form fields for missing or malformed values", () => {
      expect(getBirthdayParts(null)).toEqual({ birthday_month: "", birthday_day: "", birthday_year: "" });
      expect(getBirthdayParts("")).toEqual({ birthday_month: "", birthday_day: "", birthday_year: "" });
      expect(getBirthdayParts("12/25/1990")).toEqual({ birthday_month: "", birthday_day: "", birthday_year: "" });
      expect(getBirthdayParts("95-06-05")).toEqual({ birthday_month: "", birthday_day: "", birthday_year: "" });
    });
  });
});
