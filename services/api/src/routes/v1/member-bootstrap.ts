import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberBootstrap, getMemberDashboard, getMemberGatePlan } from "@playa-os/portal-data/members/bootstrap";
import { MEMBER_GATE_IDS } from "@playa-os/portal-data/members/onboarding-gates";
import { waiverContentSchema } from "@playa-os/portal-data/waivers/types";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { registerMobileDashboard } from "./member-mobile-dashboard";
import { rateLimit429 } from "./shared/rate-limit-response";

const text = z.string().nullable();
const profileSchema = z
  .object({
    id: z.string(),
    name: text,
    email: text,
    role: text,
    isDeveloper: z.boolean().nullable(),
    firstName: z.string(),
    lastName: z.string(),
    phone: text,
    emergencyContactName: text,
    emergencyContactPhone: text,
    dietaryRestrictions: z.array(z.string()).nullable(),
    tshirtSize: text,
    profilePhotoPath: text,
    onboardingPasswordDone: z.boolean().nullable(),
    playaName: text,
    homeCity: text,
    bio: text,
    referralCode: text,
    otherAllergies: text,
    hasEpipen: z.boolean().nullable(),
  })
  .openapi("MemberSelfProfile");
export const MemberGatePlanSchema = z
  .object({
    year: z.number().int(),
    steps: z.array(
      z.object({
        id: z.enum(MEMBER_GATE_IDS),
        status: z.enum(["complete", "pending", "not_applicable"]),
        skippable: z.boolean(),
        requirements: z.array(z.object({ id: z.string(), complete: z.boolean() })),
      }),
    ),
    nextGate: z.enum(MEMBER_GATE_IDS).nullable(),
    remainingCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
  })
  .openapi("MemberGatePlan");
export const MemberBootstrapSchema = z
  .object({
    year: z.number().int(),
    profile: profileSchema,
    gates: MemberGatePlanSchema,
    campYear: z
      .object({ transportMode: text, attendanceResponse: text, shelterWizardDone: z.boolean().nullable() })
      .nullable(),
    confirmedShelterAssignment: z.object({ id: z.string() }).nullable(),
    unsignedDocuments: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: text,
        content: z.union([z.string(), waiverContentSchema]).nullable(),
        filePath: text,
        externalUrl: text,
      }),
    ),
  })
  .openapi("MemberBootstrap", {
    description:
      "Self preparation snapshot. Unsigned document content is included only when documents is the next gate; gate status is independent of content rendering.",
  });
export const MemberDashboardSchema = z
  .object({
    year: z.number().int(),
    profile: profileSchema,
    gateInput: z.object({
      hasPaidBaseDues: z.boolean(),
      hasPaidRvDues: z.boolean(),
      ownsRvShelter: z.boolean(),
      hasSignedWaiver: z.boolean(),
      arrivalDate: text,
      departureDate: text,
      rvLengthFt: z.number().nullable(),
      rvAmperage: z.number().nullable(),
      name: text,
      phone: text,
      emergencyContactName: text,
      emergencyContactPhone: text,
      dietaryRestrictions: z.array(z.string()).nullable(),
      tshirtSize: text,
      transportMode: text,
      isAdmin: z.boolean(),
      hasInterviewerSetup: z.boolean(),
      hasProfilePhoto: z.boolean(),
    }),
    pendingDocuments: z.array(z.object({ id: z.string(), name: z.string() })),
    hasShelterAssignment: z.boolean(),
    upcomingShiftCount: z.number().int(),
    importantDates: z.array(z.object({ id: z.string(), title: z.string(), date: z.string() })),
    upcomingMeetings: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        isMandatory: z.boolean(),
        earliestDate: z.string(),
        hasRsvped: z.boolean(),
      }),
    ),
    campSettings: z.record(z.string(), z.string()),
    yearsAttended: z.array(z.number().int()),
  })
  .openapi("MemberDashboard");
const errorSchema = z.object({ error: z.string(), code: z.string() });
const bootstrapRoute = createRoute({
  method: "get",
  path: "/members/me/bootstrap",
  tags: ["Members"],
  summary: "Get the acting member's portal gates",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: MemberBootstrapSchema } },
      description: "Self-only portal bootstrap for the active camp year",
    },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    429: rateLimit429(errorSchema),
  },
});
const dashboardRoute = createRoute({
  method: "get",
  path: "/members/me/dashboard",
  tags: ["Members"],
  summary: "Get the acting member's dashboard",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: MemberDashboardSchema } },
      description: "Self-only dashboard for the active camp year",
    },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    429: rateLimit429(errorSchema),
  },
});

export const memberBootstrapRouter = new OpenAPIHono();
memberBootstrapRouter.use("*", ...withApiKeyAndMember());
const gatesRoute = createRoute({
  method: "get",
  path: "/members/me/gates",
  tags: ["Members"],
  summary: "Get the acting member's required onboarding steps and next gate",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: MemberGatePlanSchema } },
      description: "Fresh self-scoped onboarding plan for the active camp year",
    },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    429: rateLimit429(errorSchema),
  },
});
memberBootstrapRouter.openapi(gatesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  c.header("Cache-Control", "private, no-store");
  return c.json(MemberGatePlanSchema.parse(await getMemberGatePlan({ orgId, profileId })), 200);
});
memberBootstrapRouter.openapi(bootstrapRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  c.header("Cache-Control", "private, no-store");
  return c.json(MemberBootstrapSchema.parse(await getMemberBootstrap({ orgId, profileId })), 200);
});
memberBootstrapRouter.openapi(dashboardRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  return c.json(MemberDashboardSchema.parse(await getMemberDashboard({ orgId, profileId })), 200);
});

registerMobileDashboard(memberBootstrapRouter);
