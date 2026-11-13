import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getProfileById,
  getShelterAssignment,
  getShelterById,
  isEventShelterEligible,
  listAdminShelters,
  listShelters,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  assignMemberToShelterChecked,
  updateMemberShelterStatusChecked,
  updateShelterFields,
} from "@playa-os/portal-data/shelters/api-writes";
import { createShelterChecked } from "@playa-os/portal-data/shelters/create-checked";
import { inviteToShelter, joinShelter, leaveShelter, respondToInvite } from "@playa-os/portal-data/shelters/membership";
import type { Context } from "hono";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import {
  ApiError,
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../lib/errors";
import {
  eventRequired409,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveCallerOptionalEventIdentity,
  resolveOptionalEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { withDomainNotFound } from "../../lib/event-writable";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember, resolveMemberTarget } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { requireAssignmentInAnnualScope, requireShelterInAnnualScope } from "./shared/annual-shelter-scope";
import { rateLimit429 } from "./shared/rate-limit-response";

// shelter_type CHECK constraint (schema.ts ~3088).
const SHELTER_TYPES = ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"] as const;
// shelter_assignments.status CHECK constraint (schema.ts ~3820).
const ASSIGNMENT_STATUSES = ["pending", "confirmed", "invited", "declined"] as const;

const ShelterSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().nullable(),
    shelterType: z.string(),
    // Nullable since the shelters FK is ON DELETE SET NULL: a shelter survives
    // the removal of the member who owned it, with no owner until reassigned.
    ownerUserId: z.string().uuid().nullable(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the shelter is for; null on the annual path" }),
    maxOccupants: z.number().int().nullable(),
    rvLengthFt: z.number().int().nullable(),
    rvAmperage: z.number().int().nullable(),
    shelterLengthFt: z.string().nullable(),
    shelterWidthFt: z.string().nullable(),
    shelterHeightFt: z.string().nullable(),
    needsPower: z.boolean().nullable(),
    needsPumping: z.boolean().nullable(),
    shelterDescription: z.string().nullable(),
    mapX: z.number().int().nullable(),
    mapY: z.number().int().nullable(),
    orgId: z.string(),
    createdAt: z.string().nullable(),
  })
  .openapi("Shelter");

const AssignmentSchema = z
  .object({
    id: z.string(),
    shelterId: z.string(),
    userId: z.string(),
    isOwner: z.boolean().nullable(),
    status: z.string().nullable(),
    eventId: z.string().uuid().nullable().optional().openapi({ description: "Event the assignment is for" }),
    orgId: z.string(),
    createdAt: z.string().nullable(),
  })
  .openapi("ShelterAssignment");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("SheltersError");

const AdminShelterSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the shelter is for; null on the annual path" }),
    name: z.string().nullable(),
    shelterType: z.string(),
    ownerUserId: z.string().nullable(),
    ownerName: z.string().nullable(),
    maxOccupants: z.number().nullable(),
    rvLengthFt: z.number().nullable(),
    rvAmperage: z.number().nullable(),
    shelterLengthFt: z.string().nullable(),
    shelterWidthFt: z.string().nullable(),
    shelterHeightFt: z.string().nullable(),
    needsPower: z.boolean().nullable(),
    needsPumping: z.boolean().nullable(),
    shelterDescription: z.string().nullable(),
    mapX: z.number().nullable(),
    mapY: z.number().nullable(),
    members: z.array(
      z.object({
        id: z.string(),
        shelterId: z.string(),
        userId: z.string(),
        isOwner: z.boolean().nullable(),
        status: z.string().nullable(),
        member: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
      }),
    ),
  })
  .openapi("AdminShelter");
const AdminShelterListResponseSchema = paginatedResponse(AdminShelterSchema, "AdminShelterListResponse");

const scopeResponses = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event or shelter not found" },
  409: eventRequired409,
};

/** A scope for a route that has no annual default: one of eventId or year is required (ADR-132). */
function requireScopeParam(params: { year?: number; eventId?: string }) {
  if (params.year === undefined && !params.eventId) {
    throw new ValidationError("Specify eventId or year", {
      eventId: "Required when year is absent",
      year: "Required when eventId is absent",
    });
  }
}

const adminListRoute = createRoute({
  method: "get",
  path: "/shelters/admin",
  tags: ["Shelters"],
  summary: "List shelters for admin table and placement map",
  description:
    "Admin projection including owner and assigned-member names plus map coordinates. Requires `eventId` or `year` (ADR-132): an event lists only its shelters and placements; a year with no event lists that year's annual shelters; a year matching several events is 409 EVENT_REQUIRED. Requires members:read and an active admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({ ...eventScopeQuery, ...paginationQuery }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: AdminShelterListResponseSchema } },
      description: "Admin shelter rows",
    },
    ...scopeResponses,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

function mapShelter(s: {
  id: string;
  name: string | null;
  shelterType: string;
  ownerUserId: string | null;
  year: number;
  eventId: string | null;
  maxOccupants: number | null;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  shelterLengthFt: string | null;
  shelterWidthFt: string | null;
  shelterHeightFt: string | null;
  needsPower: boolean | null;
  needsPumping: boolean | null;
  shelterDescription: string | null;
  mapX: number | null;
  mapY: number | null;
  orgId: string;
  createdAt: string | null;
}) {
  return {
    id: s.id,
    name: s.name,
    shelterType: s.shelterType,
    ownerUserId: s.ownerUserId,
    year: s.year,
    eventId: s.eventId,
    maxOccupants: s.maxOccupants,
    rvLengthFt: s.rvLengthFt,
    rvAmperage: s.rvAmperage,
    shelterLengthFt: s.shelterLengthFt,
    shelterWidthFt: s.shelterWidthFt,
    shelterHeightFt: s.shelterHeightFt,
    needsPower: s.needsPower,
    needsPumping: s.needsPumping,
    shelterDescription: s.shelterDescription,
    mapX: s.mapX,
    mapY: s.mapY,
    orgId: s.orgId,
    createdAt: s.createdAt,
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/shelters",
  tags: ["Shelters"],
  summary: "List shelters",
  description:
    "List shelters in the org, optionally filtered by owner or type. Scope with `eventId` or `year` (ADR-132): an event lists its shelters; a year with no event lists that year's annual shelters; a year matching several events is 409 EVENT_REQUIRED. With neither, every annual shelter (organization-wide).",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ownerId: z.string().uuid().optional().openapi({ description: "Filter by owner profile id" }),
      shelterType: z.enum(SHELTER_TYPES).optional().openapi({ description: "Filter by shelter type" }),
      ...eventScopeQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(ShelterSchema) } }, description: "List of shelters" },
    ...scopeResponses,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/shelters/{id}",
  tags: ["Shelters"],
  summary: "Get a shelter by ID",
  description:
    "Send `eventId` (or a year that resolves to an event) to read an event's shelter; without a scope only annual shelters match.",
  security: [{ apiKey: [] }],
  request: { params: z.object({ id: z.string().uuid() }), query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: ShelterSchema } }, description: "Shelter" },
    400: scopeResponses[400],
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Shelter not found" },
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/shelters",
  tags: ["Shelters"],
  summary: "Create a shelter",
  description:
    "Requires `eventId` or `year` (ADR-132). An event shelter belongs to that event and its owner must be a confirmed, attending participant of the published event; a year with no event creates an annual shelter; a year matching several events is 409 EVENT_REQUIRED.",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ownerUserId: z.string().uuid(),
            shelterType: z.enum(SHELTER_TYPES),
            ...eventScopeBody,
            name: z.string().nullable().optional(),
            maxOccupants: z.number().int().positive().nullable().optional(),
            rvLengthFt: z.number().int().nullable().optional(),
            rvAmperage: z
              .union([z.literal(30), z.literal(50)])
              .nullable()
              .optional(),
            shelterLengthFt: z.number().nullable().optional(),
            shelterWidthFt: z.number().nullable().optional(),
            shelterHeightFt: z.number().nullable().optional(),
            needsPower: z.boolean().nullable().optional(),
            needsPumping: z.boolean().nullable().optional(),
            shelterDescription: z.string().nullable().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: ShelterSchema } }, description: "Created shelter" },
    400: scopeResponses[400],
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Event not found, owner not found in this org, or owner not eligible for the event",
    },
    409: eventRequired409,
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/shelters/{id}",
  tags: ["Shelters"],
  summary: "Update a shelter",
  description:
    "Send `eventId` (or a year that resolves to an event) to update an event's shelter; without a scope only annual shelters match.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z
            .object({
              ...eventScopeBody,
              name: z.string().nullable().optional(),
              maxOccupants: z.number().int().positive().optional(),
              rvLengthFt: z.number().int().nullable().optional(),
              rvAmperage: z
                .union([z.literal(30), z.literal(50)])
                .nullable()
                .optional(),
              shelterLengthFt: z.number().nullable().optional(),
              shelterWidthFt: z.number().nullable().optional(),
              shelterHeightFt: z.number().nullable().optional(),
              needsPower: z.boolean().optional(),
              needsPumping: z.boolean().optional(),
              shelterDescription: z.string().nullable().optional(),
            })
            .refine((body) => Object.keys(body).some((key) => key !== "year" && key !== "eventId"), {
              message: "At least one field is required",
            }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: ShelterSchema } }, description: "Updated shelter" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event or shelter not found" },
    409: eventRequired409,
  },
});

const assignRoute = createRoute({
  method: "post",
  path: "/shelters/{id}/assign",
  tags: ["Shelters"],
  summary: "Assign a member to a shelter",
  description:
    "Mirrors the portal admin assignment: one assignment per (shelter, member); 409 on duplicate. Send `eventId` (or a year that resolves to an event) for an event's shelter; the member must then be a confirmed, attending participant of the published event.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            memberId: z.string().uuid().optional().openapi({
              description: "Member profile id (defaults to the acting member; required for admin callers)",
            }),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: AssignmentSchema } }, description: "Created assignment" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin caller omitted memberId" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Event, shelter or eligible member not found",
    },
    409: eventRequiredOrConflict409(ErrorSchema, "Member already assigned"),
  },
});

const memberGetRoute = createRoute({
  method: "get",
  path: "/members/{memberId}/shelter",
  tags: ["Shelters"],
  summary: "Get a member's shelter assignment",
  description:
    "Returns the named member's current shelter assignment, or 404 if they have none. Send `eventId` (or a year that resolves to an event) for an event's assignment; without a scope only annual assignments match.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object(eventScopeQuery),
    params: z.object({
      memberId: z
        .string()
        .uuid()
        .or(z.literal("me"))
        .openapi({ description: "Member profile ID (uuid), or 'me' for the acting member" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: AssignmentSchema } }, description: "Member shelter assignment" },
    400: scopeResponses[400],
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found or no assignment" },
    409: eventRequired409,
  },
});

const memberUpdateRoute = createRoute({
  method: "patch",
  path: "/members/{memberId}/shelter",
  tags: ["Shelters"],
  summary: "Update a member's shelter assignment",
  description:
    "Updates the status of one of the member's shelter assignments. A member can hold multiple assignments, so the target is identified by shelterId. Send `eventId` (or a year that resolves to an event) for an event's assignment; without a scope only annual assignments match.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({
      memberId: z
        .string()
        .uuid()
        .or(z.literal("me"))
        .openapi({ description: "Member profile ID (uuid), or 'me' for the acting member" }),
    }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            shelterId: z.string().uuid().openapi({ description: "Which of the member's assignments to update" }),
            status: z.enum(ASSIGNMENT_STATUSES),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: AssignmentSchema } }, description: "Updated assignment" },
    400: scopeResponses[400],
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found or no assignment" },
    409: eventRequired409,
  },
});

const ShelterErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ShelterError");

function throwShelterError(code: string, error: string, eventId?: string): never {
  if (code === "not_found") throw new NotFoundError(error);
  // An archived event (ADR-132) answers 403 EVENT_READ_ONLY, like every other archived refusal.
  if (code === "read_only") throw new EventReadOnlyError(error, eventId);
  if (code === "forbidden") throw new ForbiddenError(error);
  if (code === "conflict") throw new ConflictError(error);
  throw new ApiError(error, "UNKNOWN", 500);
}

const joinShelterRoute = createRoute({
  method: "post",
  path: "/shelters/{shelterId}/join",
  tags: ["Shelters"],
  summary: "Request to join a shelter",
  description:
    "Member-scoped: the acting member requests to join a shelter (pending). With `eventId` (or a year that resolves to an event) the shelter must belong to that event. Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ shelterId: z.string().uuid() }), query: z.object(eventScopeQuery) },
  responses: {
    201: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Requested" },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    400: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Event or shelter not found" },
    409: eventRequiredOrConflict409(ShelterErrorSchema, "At capacity / already assigned"),
    429: rateLimit429(ShelterErrorSchema),
  },
});

const inviteToShelterRoute = createRoute({
  method: "post",
  path: "/shelters/{shelterId}/invites",
  tags: ["Shelters"],
  summary: "Invite a member to a shelter",
  description:
    "The shelter owner invites a member. With `eventId` (or a year that resolves to an event) the shelter must belong to that event. Requires members:write and a member token (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ shelterId: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: z.object({ ...eventScopeBody, inviteeUserId: z.string().uuid() }) } },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Invited" },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    400: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Invalid scope" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Not the owner" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Event or shelter not found" },
    409: eventRequiredOrConflict409(ShelterErrorSchema, "At capacity / already invited"),
    429: rateLimit429(ShelterErrorSchema),
  },
});

const leaveShelterRoute = createRoute({
  method: "delete",
  path: "/shelter-assignments/{assignmentId}",
  tags: ["Shelters"],
  summary: "Leave a shelter",
  description:
    "Member-scoped: the acting member leaves their own non-owner assignment. With `eventId` (or a year that resolves to an event) the assignment must belong to that event. Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ assignmentId: z.string().uuid() }), query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.boolean() }) } },
      description: "Left",
    },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    400: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Invalid scope" },
    404: {
      content: { "application/json": { schema: ShelterErrorSchema } },
      description: "Event or assignment not found",
    },
    409: eventRequiredOrConflict409(ShelterErrorSchema, "Owners cannot leave"),
    429: rateLimit429(ShelterErrorSchema),
  },
});

const respondToInviteRoute = createRoute({
  method: "put",
  path: "/shelter-assignments/{assignmentId}/response",
  tags: ["Shelters"],
  summary: "Respond to a shelter invitation",
  description:
    "Member-scoped: accept or decline the acting member's invitation. With `eventId` (or a year that resolves to an event) the invitation must belong to that event. Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ assignmentId: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: z.object({ ...eventScopeBody, accept: z.boolean() }) } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), status: z.string() }) } },
      description: "Responded",
    },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    400: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Invalid scope" },
    404: {
      content: { "application/json": { schema: ShelterErrorSchema } },
      description: "Event or invitation not found",
    },
    409: eventRequiredOrConflict409(ShelterErrorSchema, "Not a pending invitation"),
    429: rateLimit429(ShelterErrorSchema),
  },
});

/**
 * Whether the caller resolves draft events (ADR-128, playa-0i3qp.11.127): an active admin does.
 * Anyone else gets 404 for a hidden event before the domain write, so a later refusal never
 * answers a draft differently from an unknown id.
 */
const seesDrafts = (c: Context) => isActiveAdminMember(requireMember(c));

export const sheltersRouter = new OpenAPIHono();

// Shelter CRUD (the camp layout) stays org-level; the assignment endpoints are member-scoped.
sheltersRouter.use("*", ...withApiKeyAndMember());

// No dedicated shelters:* scope exists in API_KEY_SCOPES (packages/db/src/api-keys.ts),
// so shelter endpoints reuse members:read / members:write per PLA-741.
sheltersRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const { ownerId, shelterType, year, eventId } = c.req.valid("query");
    // Neither param is the documented organization-wide read of annual shelters.
    const scope = await resolveOptionalEventScope(orgId, { year, eventId });
    const rows = await listShelters(orgId, { ownerId, shelterType, ...scope });
    return c.json(rows.map(mapShelter), 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  adminListRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const { year, eventId, limit, cursor } = c.req.valid("query");
    requireScopeParam({ year, eventId });
    const scope = await resolveYearedEventScope(orgId, { year, eventId });
    const offset = decodeCursor(cursor);
    const rows = await listAdminShelters(orgId, {
      year: scope.year,
      eventId: scope.kind === "event" ? scope.event.id : undefined,
      limit: limit + 1,
      offset,
    });
    return c.json(paginate(rows, limit, offset), 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  getRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const { id } = c.req.valid("param");
    const scope = await resolveOptionalEventScope(orgId, c.req.valid("query"));
    const shelter = await getShelterById(id, orgId, scope);
    if (!shelter) {
      return c.json({ error: "Shelter not found", code: "NOT_FOUND" }, 404);
    }
    return c.json(mapShelter(shelter), 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  createRouteDef,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const { year, eventId, ...body } = c.req.valid("json");
    requireScopeParam({ year, eventId });
    // Fast-fail with the 409/403 wire contract; createShelterChecked re-checks the event in-transaction.
    const scope = await resolveYearedEventScope(orgId, { year, eventId }, { access: "write" });
    // Validate the owner profile belongs to this org before FK-referencing it
    // from the shelter row (PLA-764).
    const owner = await getProfileById(body.ownerUserId, orgId);
    if (!owner) return c.json({ error: "Owner not found", code: "NOT_FOUND" }, 404);
    // An event shelter's owner must be a confirmed, attending participant of the published event,
    // the same rule every other event-shelter write enforces.
    if (scope.kind === "event" && !(await isEventShelterEligible(orgId, scope.event.id, body.ownerUserId))) {
      return c.json({ error: "Owner is not a confirmed, attending participant of this event", code: "NOT_FOUND" }, 404);
    }
    const shelter = await withDomainNotFound(() =>
      createShelterChecked(orgId, {
        ...body,
        year: scope.year,
        eventId: scope.kind === "event" ? scope.event.id : undefined,
      }),
    );
    return c.json(mapShelter(shelter), 201);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  updateRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const { id } = c.req.valid("param");
    const { year, eventId, ...body } = c.req.valid("json");
    const scope = await resolveOptionalEventScope(orgId, { year, eventId }, { access: "write" });
    const shelter = await updateShelterFields(orgId, id, body, scope);
    if (!shelter) {
      return c.json({ error: "Shelter not found", code: "NOT_FOUND" }, 404);
    }
    return c.json(mapShelter(shelter), 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  assignRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const { id } = c.req.valid("param");
    const { year, eventId, memberId: requestedMemberId } = c.req.valid("json");
    // Member-scoped (PLA-1195): a member may only assign themselves.
    const memberId = resolveMemberTarget(c, requestedMemberId);
    const scope = await resolveCallerOptionalEventIdentity(orgId, { year, eventId }, seesDrafts(c), {
      access: "write",
    });
    const result = await assignMemberToShelterChecked(orgId, id, memberId, scope);
    if (result.notFound) {
      return c.json({ error: "Shelter not found", code: "NOT_FOUND" }, 404);
    }
    if (result.memberNotFound) {
      return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
    }
    if (result.conflict || !result.assignment) {
      return c.json({ error: "Member is already assigned to this shelter", code: "CONFLICT" }, 409);
    }
    return c.json(result.assignment, 201);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  memberGetRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    // Member-scoped (PLA-1195): a member may only read their own assignment.
    const memberId = resolveMemberTarget(c, c.req.valid("param").memberId);
    const scope = await resolveCallerOptionalEventIdentity(orgId, c.req.valid("query"), seesDrafts(c));
    const assignment = await getShelterAssignment(memberId, orgId, scope);
    if (!assignment) {
      return c.json({ error: "No shelter assignment", code: "NOT_FOUND" }, 404);
    }
    return c.json(assignment, 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  memberUpdateRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    // Member-scoped (PLA-1195): a member may only update their own assignment.
    const memberId = resolveMemberTarget(c, c.req.valid("param").memberId);
    const { shelterId, status, year, eventId } = c.req.valid("json");
    const scope = await resolveCallerOptionalEventIdentity(orgId, { year, eventId }, seesDrafts(c), {
      access: "write",
    });
    // Holding a place in an event shelter needs confirmed, attending participation; declining never does.
    if (scope.eventId && status !== "declined" && !(await isEventShelterEligible(orgId, scope.eventId, memberId))) {
      return c.json(
        { error: "Member is not a confirmed, attending participant of this event", code: "NOT_FOUND" },
        404,
      );
    }
    const assignment = await updateMemberShelterStatusChecked(orgId, memberId, shelterId, status, scope);
    if (!assignment) {
      return c.json({ error: "No shelter assignment", code: "NOT_FOUND" }, 404);
    }
    return c.json(assignment, 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  joinShelterRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { shelterId } = c.req.valid("param");
    const scope = await resolveCallerOptionalEventIdentity(orgId, c.req.valid("query"), seesDrafts(c), {
      access: "write",
    });
    await requireShelterInAnnualScope(orgId, shelterId, scope);
    const { eventId } = scope;
    const result = await joinShelter({
      hideDrafts: !seesDrafts(c),
      db: dbAdmin,
      orgId,
      userId: member.profileId,
      shelterId,
      eventId,
    });
    if (!result.ok) throwShelterError(result.code, result.error, eventId);
    return c.json({ id: result.value.id }, 201);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  inviteToShelterRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { shelterId } = c.req.valid("param");
    const { inviteeUserId, year, eventId: requestedEventId } = c.req.valid("json");
    const scope = await resolveCallerOptionalEventIdentity(orgId, { year, eventId: requestedEventId }, seesDrafts(c), {
      access: "write",
    });
    await requireShelterInAnnualScope(orgId, shelterId, scope);
    const { eventId } = scope;
    const result = await inviteToShelter({
      hideDrafts: !seesDrafts(c),
      db: dbAdmin,
      orgId,
      ownerUserId: member.profileId,
      shelterId,
      inviteeUserId,
      eventId,
    });
    if (!result.ok) throwShelterError(result.code, result.error, eventId);
    return c.json({ id: result.value.id }, 201);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  leaveShelterRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { assignmentId } = c.req.valid("param");
    const scope = await resolveCallerOptionalEventIdentity(orgId, c.req.valid("query"), seesDrafts(c), {
      access: "write",
    });
    await requireAssignmentInAnnualScope(orgId, assignmentId, scope);
    const { eventId } = scope;
    const result = await leaveShelter({
      hideDrafts: !seesDrafts(c),
      db: dbAdmin,
      orgId,
      userId: member.profileId,
      assignmentId,
      eventId,
    });
    if (!result.ok) throwShelterError(result.code, result.error, eventId);
    return c.json({ id: result.value.id, deleted: true as const }, 200);
  },
  rejectInvalidScopeParams,
);

sheltersRouter.openapi(
  respondToInviteRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { assignmentId } = c.req.valid("param");
    const { accept, year, eventId: requestedEventId } = c.req.valid("json");
    const scope = await resolveCallerOptionalEventIdentity(orgId, { year, eventId: requestedEventId }, seesDrafts(c), {
      access: "write",
    });
    await requireAssignmentInAnnualScope(orgId, assignmentId, scope);
    const { eventId } = scope;
    const result = await respondToInvite({
      hideDrafts: !seesDrafts(c),
      db: dbAdmin,
      orgId,
      userId: member.profileId,
      assignmentId,
      accept,
      eventId,
    });
    if (!result.ok) throwShelterError(result.code, result.error, eventId);
    return c.json({ id: result.value.id, status: result.value.status }, 200);
  },
  rejectInvalidScopeParams,
);
