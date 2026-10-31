import { z } from "zod";

export const eventRequirementCompletionModeSchema = z.enum(["self_attest", "admin_confirm"]);

export const eventRequirementSchema = z.strictObject({
  id: z.uuid(),
  orgId: z.uuid(),
  eventId: z.uuid(),
  templateItemId: z.uuid().nullable(),
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable(),
  required: z.boolean(),
  firstTimerOnly: z.boolean(),
  completionMode: eventRequirementCompletionModeSchema,
  templateVersion: z.number().int().positive(),
  sortOrder: z.number().int(),
});

/** Values copied from an organization template become an event-owned snapshot. */
export const eventRequirementCreateSchema = z.strictObject({
  eventId: z.uuid(),
  templateItemId: z.uuid().nullable().default(null),
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable().default(null),
  required: z.boolean().default(true),
  firstTimerOnly: z.boolean().default(false),
  completionMode: eventRequirementCompletionModeSchema.default("self_attest"),
  templateVersion: z.number().int().positive().default(1),
  sortOrder: z.number().int().default(0),
});

/** Actor, event and timestamp are supplied by the authorized server operation. */
export const eventRequirementCompletionCreateSchema = z.strictObject({
  requirementId: z.uuid(),
  profileId: z.uuid(),
  requirementVersion: z.number().int().positive(),
});

export const eventRequirementCompletionSchema = z.strictObject({
  eventId: z.uuid(),
  requirementId: z.uuid(),
  profileId: z.uuid(),
  completedByProfileId: z.uuid().nullable(),
  requirementVersion: z.number().int().positive(),
  completedAt: z.iso.datetime({ offset: true }),
});

export type EventRequirement = z.infer<typeof eventRequirementSchema>;
export type EventRequirementCreate = z.infer<typeof eventRequirementCreateSchema>;
export type EventRequirementCompletion = z.infer<typeof eventRequirementCompletionSchema>;
export type EventRequirementCompletionCreate = z.infer<typeof eventRequirementCompletionCreateSchema>;
