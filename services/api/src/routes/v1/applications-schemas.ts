import { z } from "@hono/zod-openapi";

export const APPLICATION_STATUSES = [
  "draft",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
  "spam",
] as const;

export const ApplicationSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    orgId: z.string(),
    status: z.string().nullable(),
    year: z.number().int(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    email: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    submittedAt: z.string().nullable(),
    whyJoin: z.string().nullable(),
    howHeard: z.string().nullable(),
    shelterType: z.string().nullable(),
    burningManBefore: z.boolean().nullable(),
    customFields: z.object({}).passthrough().nullable(),
  })
  .openapi("Application");

export const ApplicationErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationError");
