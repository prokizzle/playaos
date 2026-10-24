import { z } from "@hono/zod-openapi";

// Re-exported from the canonical contract so the v1 OpenAPI status enum can't
// drift from the internal application-status source of truth (PLA-928). The
// values were byte-identical to this former local copy.
export { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts";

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
    draftStep: z.number().int().nullable(),
    burningManExperience: z.string().nullable(),
    shelterMates: z.string().nullable(),
    ticketStatus: z.string().nullable(),
    buildAvailable: z.boolean().nullable(),
    buildArrival: z.string().nullable(),
    buildSkills: z.string().nullable(),
    strikeAvailable: z.boolean().nullable(),
    strikeDeparture: z.string().nullable(),
    strikeHelp: z.string().nullable(),
    agreesToPrinciples: z.boolean().nullable(),
    interviewScheduledAt: z.string().nullable(),
    interviewedAt: z.string().nullable(),
    decision: z.string().nullable(),
    rejectionReason: z.string().nullable(),
  })
  .openapi("Application");

/**
 * Admin-scoped application detail/list (PLA-1269, PLA-1322, PLA-1332): the
 * member-safe `Application` shape plus admin-managed metadata — the applicant
 * phone + birthday, referrer, socials, interviewer notes and red flags.
 */
export const ApplicationAdminSchema = ApplicationSchema.extend({
  workflowCapabilities: z
    .object({
      transitions: z.array(
        z.object({
          to: z.enum(["approved", "rejected", "waitlisted", "interviewed"]),
          enabled: z.boolean(),
          reason: z.string().optional(),
        }),
      ),
      invite: z.object({ enabled: z.boolean(), reason: z.string().optional() }),
      interviewNote: z.object({ enabled: z.boolean(), reason: z.string().optional() }),
      annotations: z.object({ notes: z.boolean(), tags: z.boolean(), scores: z.boolean() }),
    })
    .openapi("ApplicationWorkflowCapabilities"),
  phone: z.string().nullable(),
  birthday: z.string().nullable(),
  referrer: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
  socials: z.string().nullable(),
  interviewerNotes: z.array(z.unknown()),
  interviewRedFlags: z.array(z.unknown()),
  tags: z.array(z.string()),
  referredByUserId: z.string().nullable(),
  assignedInterviewerId: z.string().nullable(),
  reviewedAt: z.string().nullable(),
}).openapi("ApplicationAdmin");

/**
 * Application capacity for a camp year (PLA-1328): the approved count against
 * the camp cap.
 */
export const ApplicationCapacitySchema = z
  .object({
    current: z.number().int(),
    limit: z.number().int(),
    atCapacity: z.boolean(),
  })
  .openapi("ApplicationCapacity");

export const ApplicationErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationError");
