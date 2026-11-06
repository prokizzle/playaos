import { z } from "zod";

import { memberProfileFieldsSchema, memberTravelFieldsSchema } from "./self-profile";

const id = z.string().uuid();
export const adminMemberRoleSchema = z.enum(["applicant", "member", "admin", "super_admin"]);
export const adminMemberStatusSchema = z.enum([
  "registered",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "active",
  "rejected",
  "inactive",
]);
export const adminSubrolesSchema = z
  .array(z.enum(["super_admin", "finance", "operations", "membership", "scholarship"]))
  .max(5);
export const adminInviteMemberSchema = z
  .object({
    firstName: z.string().trim().min(1).max(200),
    lastName: z.string().trim().max(200),
    email: z.string().email(),
    phone: z.string().max(100).nullable().optional(),
    role: adminMemberRoleSchema,
    status: adminMemberStatusSchema,
    virginBurner: z.boolean().optional(),
    sendInvite: z.boolean().optional(),
  })
  .strict();
export const adminMemberOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("role"), profileId: id, role: adminMemberRoleSchema }).strict(),
  z.object({ action: z.literal("admin_roles"), profileId: id, adminRoles: adminSubrolesSchema }).strict(),
  z.object({ action: z.literal("status"), profileId: id, status: adminMemberStatusSchema }).strict(),
  z
    .object({
      action: z.literal("attendance"),
      profileId: id,
      attendanceResponse: z.enum(["attending", "not_attending", "undecided"]).nullable(),
      year: z.number().int().optional(),
      eventId: id.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("profile"),
      profileId: id,
      profile: memberProfileFieldsSchema.optional(),
      campYear: memberTravelFieldsSchema.omit({ attendanceResponse: true }).optional(),
      year: z.number().int().optional(),
      eventId: id.optional(),
    })
    .strict(),
  z.object({ action: z.literal("delete"), profileId: id }).strict(),
  adminInviteMemberSchema.extend({ action: z.literal("invite") }),
  z
    .object({
      action: z.literal("bike_interest"),
      profileId: id,
      wantsBikeRental: z.boolean(),
      bikeTypePreference: z.enum(["ebike", "pedal"]).nullable(),
      year: z.number().int().optional(),
      eventId: id.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("summer_rsvp"),
      profileId: id,
      eventId: id,
      nightsAttending: z.array(z.string().date()).max(100),
      isDayTripOnly: z.boolean(),
      dietaryRestrictions: z.string().max(2000).nullable(),
      notes: z.string().max(5000).nullable(),
    })
    .strict(),
  z.object({ action: z.literal("summer_cancel"), rsvpId: id }).strict(),
  z.object({ action: z.literal("meeting_rsvp"), profileId: id, meetingId: id, dateOptionId: id }).strict(),
  z.object({ action: z.literal("meeting_cancel"), profileId: id, meetingId: id }).strict(),
]);
export type AdminMemberOperation = z.infer<typeof adminMemberOperationSchema>;
