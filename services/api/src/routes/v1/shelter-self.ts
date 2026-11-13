import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberShelterPage, type MemberShelterScope } from "@playa-os/portal-data/shelters/member-page";
import {
  createOwnedShelter,
  deleteOwnedShelter,
  OwnerShelterError,
  updateOwnedShelter,
} from "@playa-os/portal-data/shelters/owner";

import { ApiError } from "../../lib/errors";
import {
  type EventScopeOptions,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveCallerOptionalEventIdentity,
  resolveCallerRequestEventScope,
  resolveMemberYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { requireShelterInAnnualScope } from "./shared/annual-shelter-scope";
import { rateLimit429 } from "./shared/rate-limit-response";

const shelterTypes = z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]);
export const OwnerShelterPatchSchema = z
  .object({
    name: z.string().max(100).nullable().optional(),
    maxOccupants: z.number().int().min(1).max(100).optional(),
    rvLengthFt: z.number().int().positive().nullable().optional(),
    rvAmperage: z
      .union([z.literal(30), z.literal(50)])
      .nullable()
      .optional(),
    shelterLengthFt: z.number().positive().nullable().optional(),
    shelterWidthFt: z.number().positive().nullable().optional(),
    shelterHeightFt: z.number().positive().nullable().optional(),
    needsPower: z.boolean().optional(),
    needsPumping: z.boolean().optional(),
    shelterDescription: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .openapi("OwnerShelterPatch");
export const OwnerShelterCreateSchema = OwnerShelterPatchSchema.extend({
  year: z.number().int().min(2000).max(2100).optional(),
  shelterType: shelterTypes,
  maxOccupants: z.number().int().min(1).max(100),
  payerUserId: z.string().uuid().nullable().optional(),
  mateUserIds: z.array(z.string().uuid()).max(99).optional(),
  completeWizard: z.boolean().optional(),
  hasSpaceForOthers: z.boolean().optional(),
  askingPrice: z.number().min(0).max(1000000).nullable().optional(),
})
  .strict()
  .openapi("OwnerShelterCreate");
/** The member create body: the owner fields plus the ADR-132 event scope. */
const MemberShelterCreateSchema = OwnerShelterCreateSchema.extend({ eventId: eventScopeBody.eventId })
  .strict()
  .openapi("MemberShelterCreate");
const MemberShelterSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    shelterType: z.string(),
    maxOccupants: z.number(),
    rvLengthFt: z.number().nullable(),
    rvAmperage: z.number().nullable(),
    shelterLengthFt: z.number().nullable(),
    shelterWidthFt: z.number().nullable(),
    shelterHeightFt: z.number().nullable(),
    needsPower: z.boolean().nullable(),
    needsPumping: z.boolean().nullable(),
    shelterDescription: z.string().nullable(),
    members: z.array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        isOwner: z.boolean(),
        assignmentId: z.string(),
        status: z.string(),
      }),
    ),
  })
  .openapi("MemberShelter");
export const MemberShelterPageSchema = z
  .object({
    currentAssignment: z.object({ id: z.string(), isOwner: z.boolean(), shelter: MemberShelterSchema }).nullable(),
    availableShelters: z.array(MemberShelterSchema),
    pendingInvites: z.array(
      z.object({
        id: z.string(),
        shelter: z.object({
          id: z.string(),
          name: z.string().nullable(),
          shelterType: z.string(),
          ownerName: z.string().nullable(),
        }),
      }),
    ),
  })
  .openapi("MemberShelterPage");
const errors = z.object({ error: z.string(), code: z.string() });
const failures = {
  400: { description: "Invalid input", content: { "application/json": { schema: errors } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: errors } } },
  403: { description: "Forbidden", content: { "application/json": { schema: errors } } },
  404: { description: "Event or record not found", content: { "application/json": { schema: errors } } },
  409: eventRequiredOrConflict409(errors, "Conflict"),
  429: rateLimit429(errors),
};
const security = [{ apiKey: [], memberToken: [] }];
const tags = ["Shelters"];
const listRoute = createRoute({
  method: "get",
  path: "/members/me/shelters",
  tags,
  security,
  summary: "Get the acting member's shelter page",
  description:
    "Scope with `eventId` or `year` (ADR-132); with neither, the active camp year (400 when none is configured). An event lists only its shelters; a year with no event lists that year's annual shelters; a year matching several events is 409 EVENT_REQUIRED.",
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      description: "Member shelter cards and own invitations",
      content: { "application/json": { schema: MemberShelterPageSchema } },
    },
    ...failures,
  },
});
const create = createRoute({
  method: "post",
  path: "/members/me/shelters",
  tags,
  security,
  summary: "Create an owned shelter and optional wizard invitations",
  description:
    "Scope with `eventId` or `year` (ADR-132); with neither, the active camp year. An event shelter needs the owner and every invitee to be confirmed, attending participants of the published event.",
  request: { body: { required: true, content: { "application/json": { schema: MemberShelterCreateSchema } } } },
  responses: {
    201: {
      description: "Shelter created",
      content: { "application/json": { schema: z.object({ shelterId: z.string(), shareUrl: z.string().nullable() }) } },
    },
    ...failures,
  },
});
const update = createRoute({
  method: "patch",
  path: "/members/me/shelters/{id}",
  tags,
  security,
  summary: "Update an owned shelter",
  description:
    "Send `eventId` (or a year that resolves to an event) to update an event's shelter; without a scope only annual shelters match.",
  request: {
    params: z.object({ id: z.string().uuid() }),
    query: z.object(eventScopeQuery),
    body: { required: true, content: { "application/json": { schema: OwnerShelterPatchSchema } } },
  },
  responses: {
    200: {
      description: "Shelter updated",
      content: { "application/json": { schema: z.object({ updated: z.literal(true) }) } },
    },
    ...failures,
  },
});
const remove = createRoute({
  method: "delete",
  path: "/members/me/shelters/{id}",
  tags,
  security,
  summary: "Delete an owned shelter and its RV addon assignment",
  description:
    "Send `eventId` (or a year that resolves to an event) to delete an event's shelter; without a scope only annual shelters match.",
  request: { params: z.object({ id: z.string().uuid() }), query: z.object(eventScopeQuery) },
  responses: {
    200: {
      description: "Shelter deleted",
      content: { "application/json": { schema: z.object({ shelterType: z.string() }) } },
    },
    ...failures,
  },
});
async function ownerOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof OwnerShelterError) {
      const status = { validation: 400, forbidden: 403, not_found: 404, conflict: 409 }[error.code];
      const code = {
        validation: "VALIDATION",
        forbidden: "FORBIDDEN",
        not_found: "NOT_FOUND",
        conflict: "CONFLICT",
      } as const;
      throw new ApiError(error.message, code[error.code], status);
    }
    throw error;
  }
}
export const shelterSelfRouter = new OpenAPIHono();
shelterSelfRouter.use("*", ...withApiKeyAndMember());
/**
 * Neither param: the configured active camp year (never the clock), resolved like a year-only call.
 * Drafts are admin-only (ADR-128): for anyone else a draft `eventId` is 404 before the year is
 * checked, so a mismatched or missing year cannot tell a hidden draft from an unknown id.
 */
async function memberShelterScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
  options: EventScopeOptions = {},
) {
  const scope = await resolveMemberYearedEventScope(orgId, params, seesDrafts, options);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}
/**
 * The page scope: the event alone when `eventId` is sent (an undated event needs no year label), else
 * the year. Drafts are admin-only (ADR-128, playa-0i3qp.11.127): for a caller who does not see them,
 * a draft `eventId` is 404 like an unknown one and a year leaves its drafts out.
 */
async function shelterPageScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  seesDrafts: boolean,
): Promise<MemberShelterScope> {
  const scope = params.eventId
    ? await resolveCallerRequestEventScope(orgId, params, seesDrafts)
    : await resolveMemberYearedEventScope(orgId, params, seesDrafts);
  return scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
}
shelterSelfRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const params = c.req.valid("query");
    const scope = await shelterPageScope(orgId, params, isActiveAdminMember(member));
    return c.json(await getMemberShelterPage({ orgId, userId: member.profileId, scope }), 200);
  },
  rejectInvalidScopeParams,
);
shelterSelfRouter.openapi(
  create,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { profileId: userId, supabaseUserId } = member;
    const { year, eventId, ...data } = c.req.valid("json");
    const scope = await memberShelterScope(orgId, { year, eventId }, isActiveAdminMember(member), { access: "write" });
    return c.json(
      await ownerOperation(() => createOwnedShelter({ orgId, userId, supabaseUserId }, { ...data, ...scope })),
      201,
    );
  },
  rejectInvalidScopeParams,
);
shelterSelfRouter.openapi(
  update,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const userId = member.profileId;
    const { id } = c.req.valid("param");
    const scope = await resolveCallerOptionalEventIdentity(orgId, c.req.valid("query"), isActiveAdminMember(member), {
      access: "write",
    });
    await requireShelterInAnnualScope(orgId, id, scope);
    return c.json(
      await ownerOperation(() =>
        updateOwnedShelter(
          { orgId, userId, hideDrafts: !isActiveAdminMember(member) },
          id,
          c.req.valid("json"),
          scope.eventId,
        ),
      ),
      200,
    );
  },
  rejectInvalidScopeParams,
);
shelterSelfRouter.openapi(
  remove,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const userId = member.profileId;
    const { id } = c.req.valid("param");
    const scope = await resolveCallerOptionalEventIdentity(orgId, c.req.valid("query"), isActiveAdminMember(member), {
      access: "write",
    });
    await requireShelterInAnnualScope(orgId, id, scope);
    return c.json(
      await ownerOperation(() =>
        deleteOwnedShelter({ orgId, userId, hideDrafts: !isActiveAdminMember(member) }, id, scope.eventId),
      ),
      200,
    );
  },
  rejectInvalidScopeParams,
);
