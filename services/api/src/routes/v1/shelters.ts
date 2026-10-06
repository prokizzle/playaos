import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignMemberToShelter,
  createShelter,
  getProfileById,
  getShelterAssignment,
  getShelterById,
  listAdminShelters,
  listShelters,
  updateMemberShelterStatus,
  updateShelterById,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { inviteToShelter, joinShelter, leaveShelter, respondToInvite } from "@playa-os/portal-data/shelters/membership";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember, resolveMemberTarget } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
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
const adminShelterYearSchema = z
  .string()
  .regex(/^\d{4}$/)
  .openapi({
    param: { name: "year", in: "query" },
    description: "Camp year (2000-2200)",
    example: "2026",
  })
  .refine((year) => Number(year) >= 2000 && Number(year) <= 2200)
  .transform(Number);

const adminListRoute = createRoute({
  method: "get",
  path: "/shelters/admin",
  tags: ["Shelters"],
  summary: "List shelters for admin table and placement map",
  description:
    "Admin projection including owner and assigned-member names plus map coordinates. Requires members:read and an active admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({ year: adminShelterYearSchema, ...paginationQuery }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: AdminShelterListResponseSchema } },
      description: "Admin shelter rows",
    },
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
  description: "List shelters in the org, optionally filtered by owner, type, or year.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ownerId: z.string().uuid().optional().openapi({ description: "Filter by owner profile id" }),
      shelterType: z.enum(SHELTER_TYPES).optional().openapi({ description: "Filter by shelter type" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(ShelterSchema) } }, description: "List of shelters" },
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
  security: [{ apiKey: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: ShelterSchema } }, description: "Shelter" },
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
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ownerUserId: z.string().uuid(),
            shelterType: z.enum(SHELTER_TYPES),
            year: z.number().int(),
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
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Owner not found in this org" },
  },
});

const updateRoute = createRoute({
  method: "patch",
  path: "/shelters/{id}",
  tags: ["Shelters"],
  summary: "Update a shelter",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z
            .object({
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
            .refine((body) => Object.keys(body).length > 0, { message: "At least one field is required" }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: ShelterSchema } }, description: "Updated shelter" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Shelter not found" },
  },
});

const assignRoute = createRoute({
  method: "post",
  path: "/shelters/{id}/assign",
  tags: ["Shelters"],
  summary: "Assign a member to a shelter",
  description: "Mirrors the portal admin assignment: one assignment per (shelter, member); 409 on duplicate.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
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
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Shelter not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Member already assigned" },
  },
});

const memberGetRoute = createRoute({
  method: "get",
  path: "/members/{memberId}/shelter",
  tags: ["Shelters"],
  summary: "Get a member's shelter assignment",
  description: "Returns the named member's current shelter assignment, or 404 if they have none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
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
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "No assignment" },
  },
});

const memberUpdateRoute = createRoute({
  method: "patch",
  path: "/members/{memberId}/shelter",
  tags: ["Shelters"],
  summary: "Update a member's shelter assignment",
  description:
    "Updates the status of one of the member's shelter assignments. A member can hold multiple assignments, so the target is identified by shelterId.",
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
            shelterId: z.string().uuid().openapi({ description: "Which of the member's assignments to update" }),
            status: z.enum(ASSIGNMENT_STATUSES),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: AssignmentSchema } }, description: "Updated assignment" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "No assignment" },
  },
});

const ShelterErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ShelterError");

function throwShelterError(code: string, error: string): never {
  if (code === "not_found") throw new NotFoundError(error);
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
    "Member-scoped: the acting member requests to join a shelter (pending). Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ shelterId: z.string().uuid() }) },
  responses: {
    201: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Requested" },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Shelter not found" },
    409: {
      content: { "application/json": { schema: ShelterErrorSchema } },
      description: "At capacity / already assigned",
    },
    429: rateLimit429(ShelterErrorSchema),
  },
});

const inviteToShelterRoute = createRoute({
  method: "post",
  path: "/shelters/{shelterId}/invites",
  tags: ["Shelters"],
  summary: "Invite a member to a shelter",
  description: "The shelter owner invites a member. Requires members:write and a member token (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ shelterId: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: z.object({ inviteeUserId: z.string().uuid() }) } },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Invited" },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Not the owner" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Shelter not found" },
    409: {
      content: { "application/json": { schema: ShelterErrorSchema } },
      description: "At capacity / already invited",
    },
    429: rateLimit429(ShelterErrorSchema),
  },
});

const leaveShelterRoute = createRoute({
  method: "delete",
  path: "/shelter-assignments/{assignmentId}",
  tags: ["Shelters"],
  summary: "Leave a shelter",
  description:
    "Member-scoped: the acting member leaves their own non-owner assignment. Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ assignmentId: z.string().uuid() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.boolean() }) } },
      description: "Left",
    },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Assignment not found" },
    409: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Owners cannot leave" },
    429: rateLimit429(ShelterErrorSchema),
  },
});

const respondToInviteRoute = createRoute({
  method: "put",
  path: "/shelter-assignments/{assignmentId}/response",
  tags: ["Shelters"],
  summary: "Respond to a shelter invitation",
  description: "Member-scoped: accept or decline the acting member's invitation. Requires members:write (PLA-1260).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ assignmentId: z.string().uuid() }),
    body: { content: { "application/json": { schema: z.object({ accept: z.boolean() }) } }, required: true },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), status: z.string() }) } },
      description: "Responded",
    },
    401: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Invitation not found" },
    409: { content: { "application/json": { schema: ShelterErrorSchema } }, description: "Not a pending invitation" },
    429: rateLimit429(ShelterErrorSchema),
  },
});

export const sheltersRouter = new OpenAPIHono();

// Shelter CRUD (the camp layout) stays org-level; the assignment endpoints are member-scoped.
sheltersRouter.use("*", ...withApiKeyAndMember());

// No dedicated shelters:* scope exists in API_KEY_SCOPES (packages/db/src/api-keys.ts),
// so shelter endpoints reuse members:read / members:write per PLA-741.
sheltersRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { ownerId, shelterType, year } = c.req.valid("query");
  const rows = await listShelters(orgId, { ownerId, shelterType, year });
  return c.json(rows.map(mapShelter), 200);
});

sheltersRouter.openapi(adminListRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listAdminShelters(orgId, { year, limit: limit + 1, offset });
  return c.json(paginate(rows, limit, offset), 200);
});

sheltersRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const shelter = await getShelterById(id, orgId);
  if (!shelter) {
    return c.json({ error: "Shelter not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(mapShelter(shelter), 200);
});

sheltersRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  // Validate the owner profile belongs to this org before FK-referencing it
  // from the shelter row (PLA-764).
  const owner = await getProfileById(body.ownerUserId, orgId);
  if (!owner) return c.json({ error: "Owner not found", code: "NOT_FOUND" }, 404);
  const shelter = await createShelter(orgId, body);
  return c.json(mapShelter(shelter), 201);
});

sheltersRouter.openapi(updateRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const shelter = await updateShelterById(id, orgId, body);
  if (!shelter) {
    return c.json({ error: "Shelter not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(mapShelter(shelter), 200);
});

sheltersRouter.openapi(assignRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { id } = c.req.valid("param");
  // Member-scoped (PLA-1195): a member may only assign themselves.
  const memberId = resolveMemberTarget(c, c.req.valid("json").memberId);
  const result = await assignMemberToShelter(orgId, id, memberId);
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
});

sheltersRouter.openapi(memberGetRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // Member-scoped (PLA-1195): a member may only read their own assignment.
  const memberId = resolveMemberTarget(c, c.req.valid("param").memberId);
  const assignment = await getShelterAssignment(memberId, orgId);
  if (!assignment) {
    return c.json({ error: "No shelter assignment", code: "NOT_FOUND" }, 404);
  }
  return c.json(assignment, 200);
});

sheltersRouter.openapi(memberUpdateRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  // Member-scoped (PLA-1195): a member may only update their own assignment.
  const memberId = resolveMemberTarget(c, c.req.valid("param").memberId);
  const { shelterId, status } = c.req.valid("json");
  const assignment = await updateMemberShelterStatus(orgId, memberId, shelterId, status);
  if (!assignment) {
    return c.json({ error: "No shelter assignment", code: "NOT_FOUND" }, 404);
  }
  return c.json(assignment, 200);
});

sheltersRouter.openapi(joinShelterRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { shelterId } = c.req.valid("param");
  const result = await joinShelter({ db: dbAdmin, orgId, userId: member.profileId, shelterId });
  if (!result.ok) throwShelterError(result.code, result.error);
  return c.json({ id: result.value.id }, 201);
});

sheltersRouter.openapi(inviteToShelterRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { shelterId } = c.req.valid("param");
  const { inviteeUserId } = c.req.valid("json");
  const result = await inviteToShelter({ db: dbAdmin, orgId, ownerUserId: member.profileId, shelterId, inviteeUserId });
  if (!result.ok) throwShelterError(result.code, result.error);
  return c.json({ id: result.value.id }, 201);
});

sheltersRouter.openapi(leaveShelterRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { assignmentId } = c.req.valid("param");
  const result = await leaveShelter({ db: dbAdmin, orgId, userId: member.profileId, assignmentId });
  if (!result.ok) throwShelterError(result.code, result.error);
  return c.json({ id: result.value.id, deleted: true as const }, 200);
});

sheltersRouter.openapi(respondToInviteRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { assignmentId } = c.req.valid("param");
  const { accept } = c.req.valid("json");
  const result = await respondToInvite({ db: dbAdmin, orgId, userId: member.profileId, assignmentId, accept });
  if (!result.ok) throwShelterError(result.code, result.error);
  return c.json({ id: result.value.id, status: result.value.status }, 200);
});
