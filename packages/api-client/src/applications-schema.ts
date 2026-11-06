import { z } from "zod";

// Single source of truth for the apply-wizard form shape.
// The portal apply flow and the @playaos/react <ApplicationForm> SDK both import
// from here so the validation contract can never drift between them (PLA-483).
// `ApplicationCreatePayload` in ./types.ts is the zod-free wire mirror; a type
// equivalence test (applications-schema.test.ts) keeps the two locked together.

// Per-step validation schemas
export const step0Schema = z.object({
  acknowledged_expectations: z.literal(true, {
    error: "Please acknowledge the expectations to continue",
  }),
});

export const step1Schema = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  email: z.string().email("Invalid email address"),
  phone: z.string().min(10, "Phone number is required"),
  referral_code: z.string().optional(),
  socials: z.string().optional(),
  birthday: z.string().min(1, "Birthday is required"),
  hometown: z.string().min(1, "Location is required"),
});

export const step2Schema = z.object({
  how_heard: z.string().min(1, "Please tell us how you heard about us"),
  burning_man_before: z.enum(["yes", "no"], { error: "Please select an option" }),
  burning_man_years: z.string().optional(),
});

export const step3Schema = z.object({
  shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van", "unsure"], {
    error: "Please select a shelter type",
  }),
  shelter_mates: z.string().optional(),
  ticket_status: z.enum(["looking", "have_ticket", "unsure"], { error: "Please select your ticket status" }),
});

export const step4Schema = z
  .object({
    build_available: z.boolean(),
    build_skills: z.string().optional(),
    strike_available: z.boolean(),
    strike_help: z.string().optional(),
    // commitmentId → value. Integers only on the number branch (per dataType);
    // per-commitment bounds (min/max) are validated against the live defs at
    // form-render + on the server, not here (PLA-682).
    commitments: z.record(z.string(), z.union([z.number().int(), z.boolean()])).optional(),
  })
  .refine((data) => !data.build_available || data.build_skills, {
    message: "Please tell us about your build skills",
    path: ["build_skills"],
  })
  .refine((data) => !data.strike_available || data.strike_help, {
    message: "Please tell us how you can help with strike",
    path: ["strike_help"],
  });

export const step5Schema = z.object({
  about_yourself: z.string().min(50, "Please write at least 50 characters about yourself"),
  agrees_to_principles: z.literal(true, { error: "You must agree to the 10 Principles" }),
});

// Combined schema for API-level validation — permissive so external camps
// can submit applications with only first_name + last_name + email + custom_fields.
// Step schemas (above) remain strict for the PlayaOS wizard UI.
export const applicationSchema = z.object({
  submission_id: z.string().uuid().optional(),
  /** The event applied to (ADR-132). Required only when the active camp year has several events. */
  event_id: z.string().uuid().optional(),
  acknowledged_expectations: z.literal(true).optional(),
  first_name: z.string().min(1),
  last_name: z.string(),
  email: z.string().email(),
  phone: z.string().optional(),
  referral_code: z.string().optional(),
  socials: z.string().optional(),
  birthday: z.string().optional(),
  hometown: z.string().optional(),
  how_heard: z.string().optional(),
  burning_man_before: z.enum(["yes", "no"]).optional(),
  burning_man_years: z.string().optional(),
  shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van", "unsure"]).optional(),
  shelter_mates: z.string().optional(),
  ticket_status: z.enum(["looking", "have_ticket", "unsure"]).optional(),
  build_available: z.boolean().optional(),
  build_skills: z.string().optional(),
  strike_available: z.boolean().optional(),
  strike_help: z.string().optional(),
  about_yourself: z.string().optional(),
  agrees_to_principles: z.literal(true).optional(),
  // Permissive at the API level (no bounds checks) — the server validates each
  // value against the live commitment definition before seeding (PLA-682).
  commitments: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
  custom_fields: z.object({}).passthrough().optional(),
});

export type ApplicationFormData = z.infer<typeof applicationSchema>;
export type Step0Data = z.infer<typeof step0Schema>;
export type Step1Data = z.infer<typeof step1Schema>;
export type Step2Data = z.infer<typeof step2Schema>;
export type Step3Data = z.infer<typeof step3Schema>;
export type Step4Data = z.infer<typeof step4Schema>;
export type Step5Data = z.infer<typeof step5Schema>;
