import { describe, expect, it } from "vitest";

import { type ApplicationFormData, applicationSchema, step4Schema, step5Schema } from "./applications-schema.js";
import type { ApplicationCreatePayload } from "./types.js";

// Compile-time single-source-of-truth guard (PLA-483): the zod-inferred form type
// and the zod-free wire payload must stay mutually assignable. tsc fails here on drift,
// replacing the old "kept in sync manually" comment with an enforced contract.
type AssertExtends<A, B> = A extends B ? true : never;
const _formMatchesPayload: AssertExtends<ApplicationFormData, ApplicationCreatePayload> = true;
const _payloadMatchesForm: AssertExtends<ApplicationCreatePayload, ApplicationFormData> = true;
void _formMatchesPayload;
void _payloadMatchesForm;
// Mutual assignability misses an optional field present on only one side, so `event_id` went
// missing from the payload unnoticed. The key sets must match exactly as well.
type AssertSameKeys<A, B> = [keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? true : never) : never;
const _sameKeys: AssertSameKeys<ApplicationFormData, ApplicationCreatePayload> = true;
void _sameKeys;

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

    it("accepts a commitments record of integers and booleans", () => {
      const result = step4Schema.safeParse({
        build_available: false,
        strike_available: false,
        commitments: { "commitment-1": 3, "commitment-2": true },
      });
      expect(result.success).toBe(true);
    });

    it("rejects a non-integer commitment value", () => {
      const result = step4Schema.safeParse({
        build_available: false,
        strike_available: false,
        commitments: { "commitment-1": 3.5 },
      });
      expect(result.success).toBe(false);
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
    it("accepts a mononym without fabricated surname or uncollected consent", () => {
      const result = applicationSchema.parse({ first_name: "Cher", last_name: "", email: "cher@example.com" });
      expect(result.last_name).toBe("");
      expect(result).not.toHaveProperty("agrees_to_principles");
      expect(result).not.toHaveProperty("acknowledged_expectations");
    });

    it("validates an optional opaque submission UUID", () => {
      const payload = { first_name: "Cher", last_name: "", email: "cher@example.com" };
      expect(applicationSchema.safeParse({ ...payload, submission_id: "not-a-uuid" }).success).toBe(false);
      expect(
        applicationSchema.parse({ ...payload, submission_id: "e64fc29c-b2f2-4a71-a290-ef0761ebc409" }),
      ).toHaveProperty("submission_id", "e64fc29c-b2f2-4a71-a290-ef0761ebc409");
    });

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

    it("accepts commitment values", () => {
      const result = applicationSchema.safeParse({
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        commitments: { "commitment-1": 5, "commitment-2": false },
      });
      expect(result.success).toBe(true);
    });
  });
});
