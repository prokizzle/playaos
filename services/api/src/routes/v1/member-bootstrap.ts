import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberBootstrap, getMemberDashboard, getMemberGatePlan } from "@playa-os/portal-data/members/bootstrap";
import { MEMBER_GATE_IDS } from "@playa-os/portal-data/members/onboarding-gates";
import { waiverContentSchema } from "@playa-os/portal-data/waivers/types";

import { eventIdField, eventRequired409, eventScopeQuery, rejectInvalidScopeParams } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { registerMobileDashboard } from "./member-mobile-dashboard";
import { memberReadScope, scopeEventId } from "./shared/member-read-scope";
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
    eventId: eventIdField,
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
    eventId: eventIdField,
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
    eventId: eventIdField,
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
      dietaryApplicable: z
        .boolean()
        .openapi({ description: "False when the event has kitchen management disabled: no dietary requirement" }),
      tshirtSize: text,
      tshirtSizeApplicable: z
        .boolean()
        .openapi({ description: "False when the event has camp logistics disabled: no shirt-size requirement" }),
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
const scopeQuery = z.object(eventScopeQuery);
const scopeResponses = {
  400: {
    content: { "application/json": { schema: errorSchema } },
    description:
      "Invalid scope, no camp year configured when neither is sent, or (admins only) a year that disagrees with eventId",
  },
  404: {
    content: { "application/json": { schema: errorSchema } },
    description:
      "Event not found. For anyone but an active admin, also a draft event or a year that disagrees with eventId",
  },
  409: eventRequired409,
};
const scopeDescription =
  " Scoped to `eventId`, else an unambiguous `year`, else the configured active camp year (never the server clock). Drafts are admin-only: for anyone else a year leaves its draft events out, so one remaining event resolves to it and a year of drafts only reads the annual scope.";
const bootstrapRoute = createRoute({
  method: "get",
  path: "/members/me/bootstrap",
  tags: ["Members"],
  summary: "Get the acting member's portal gates",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: scopeQuery },
  responses: {
    ...scopeResponses,
    200: {
      content: { "application/json": { schema: MemberBootstrapSchema } },
      description: `Self-only portal bootstrap.${scopeDescription}`,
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
  request: { query: scopeQuery },
  responses: {
    ...scopeResponses,
    200: {
      content: { "application/json": { schema: MemberDashboardSchema } },
      description: `Self-only dashboard.${scopeDescription}`,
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
  request: { query: scopeQuery },
  responses: {
    ...scopeResponses,
    200: {
      content: { "application/json": { schema: MemberGatePlanSchema } },
      description: `Fresh self-scoped onboarding plan.${scopeDescription}`,
    },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    429: rateLimit429(errorSchema),
  },
});
memberBootstrapRouter.openapi(
  gatesRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { profileId } = member;
    const scope = await memberReadScope(orgId, c.req.valid("query"), member);
    c.header("Cache-Control", "private, no-store");
    const plan = await getMemberGatePlan({ orgId, profileId }, scope);
    return c.json(MemberGatePlanSchema.parse({ ...plan, eventId: scopeEventId(scope) }), 200);
  },
  rejectInvalidScopeParams,
);
memberBootstrapRouter.openapi(
  bootstrapRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { profileId } = member;
    const scope = await memberReadScope(orgId, c.req.valid("query"), member);
    c.header("Cache-Control", "private, no-store");
    const eventId = scopeEventId(scope);
    const bootstrap = await getMemberBootstrap({ orgId, profileId }, scope);
    return c.json(MemberBootstrapSchema.parse({ ...bootstrap, eventId, gates: { ...bootstrap.gates, eventId } }), 200);
  },
  rejectInvalidScopeParams,
);
memberBootstrapRouter.openapi(
  dashboardRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { profileId } = member;
    const scope = await memberReadScope(orgId, c.req.valid("query"), member);
    const dashboard = await getMemberDashboard({ orgId, profileId }, scope);
    return c.json(MemberDashboardSchema.parse({ ...dashboard, eventId: scopeEventId(scope) }), 200);
  },
  rejectInvalidScopeParams,
);

registerMobileDashboard(memberBootstrapRouter);
