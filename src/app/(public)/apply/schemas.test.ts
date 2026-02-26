import { describe, expect, it } from "vitest";

import { applicationSchema, step4Schema, step5Schema } from "./schemas";

describe("apply schemas", () => {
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
    it("passes when about_yourself has 50+ chars and agrees_to_principles is true", () => {
      const result = step5Schema.safeParse({
        about_yourself: "A".repeat(50),
        agrees_to_principles: true,
      });
      expect(result.success).toBe(true);
    });

    it("fails when agrees_to_principles is false with 10 Principles message", () => {
      const result = step5Schema.safeParse({
        about_yourself: "A".repeat(50),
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
        about_yourself: "A".repeat(50),
        agrees_to_principles: true,
      });
      expect(result.success).toBe(true);
    });
  });
});
