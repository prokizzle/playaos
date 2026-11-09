import { z } from "zod";

import { normalizeDietaryRestrictions } from "./dietary-restrictions";

/** Trimmed, non-blank answers; a "none" placeholder and case-insensitive duplicates are dropped. */
const dietaryRestrictionsSchema = z.array(z.string().trim().min(1).max(120)).transform(normalizeDietaryRestrictions);

export const eventParticipationStatusSchema = z.enum([
  "pending",
  "confirmed",
  "waitlisted",
  "declined",
  "cancelled",
  "legacy_unknown",
]);

export const eventAttendanceResponseSchema = z.enum(["attending", "not_attending", "undecided"]);

export const eventParticipationSchema = z
  .strictObject({
    eventId: z.uuid(),
    status: eventParticipationStatusSchema,
    attendanceResponse: eventAttendanceResponseSchema.nullable(),
    arrivalDate: z.iso.date().nullable(),
    departureDate: z.iso.date().nullable(),
    dietaryRestrictions: dietaryRestrictionsSchema.nullable(),
  })
  .superRefine((participation, ctx) => {
    if (
      participation.arrivalDate &&
      participation.departureDate &&
      participation.arrivalDate > participation.departureDate
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["departureDate"],
        message: "Departure date must be on or after arrival date",
      });
    }
  });

/** Client input cannot choose approval state; the event registration flow assigns it. */
export const eventParticipationCreateSchema = z
  .strictObject({
    eventId: z.uuid(),
    attendanceResponse: eventAttendanceResponseSchema.nullable().default("undecided"),
    arrivalDate: z.iso.date().nullable().default(null),
    departureDate: z.iso.date().nullable().default(null),
    dietaryRestrictions: dietaryRestrictionsSchema.nullable().default(null),
  })
  .superRefine((participation, ctx) => {
    if (
      participation.arrivalDate &&
      participation.departureDate &&
      participation.arrivalDate > participation.departureDate
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["departureDate"],
        message: "Departure date must be on or after arrival date",
      });
    }
  });

export const campParticipationDetailsSchema = z.strictObject({
  isBuildCrew: z.boolean().nullable(),
  isStrikeCrew: z.boolean().nullable(),
  transportMode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "rideshare", "other", "burner_air", "private_plane"])
    .nullable(),
  ticketStatus: z.enum(["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"]).nullable(),
  ticketConfirmationNumber: z.string().trim().max(200).nullable(),
  vehiclePassStatus: z.enum(["need_pass", "have_pass", "not_needed"]).nullable(),
  vehiclePassConfirmation: z.string().trim().max(200).nullable(),
  wantsBikeRental: z.boolean().nullable(),
  containerService: z.string().trim().max(120).nullable(),
  containerItemCount: z.number().int().nonnegative().nullable(),
  containerShippingNotes: z.string().max(2000).nullable(),
});

export const eventParticipationRoleSchema = z.string().trim().min(1).max(80);

export type EventParticipation = z.infer<typeof eventParticipationSchema>;
export type CampParticipationDetails = z.infer<typeof campParticipationDetailsSchema>;
