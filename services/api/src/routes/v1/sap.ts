import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { isActiveAdminProfileStatus } from "@playa-os/db/profile-status";
import {
  createSapAssignment,
  deleteSapAssignment,
  deleteSapDayAllocation,
  getSapAllocation,
  getSapRoster,
  listSapAssignments,
  listSapDayAllocations,
  type SapScope,
  updateSapAllocation,
  updateSapAssignment,
  updateSapDayAllocation,
  upsertSapDayAllocation,
} from "@playa-os/portal-data/queries/sap";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";
import type { Context } from "hono";

import { ApiError, ConflictError, ForbiddenError, ValidationError } from "../../lib/errors";
import {
  configuredCampYear,
  type EventScopeOptions,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventRequiredOrConflict409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveOptionalEventIdentity,
  resolveOptionalEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isAdminMember, requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

function mapPortalError(err: unknown): never {
  if (err instanceof PortalValidationError) throw new ValidationError(err.message, err.fields);
  if (err instanceof PortalConflictError) throw new ConflictError(err.message);
  if (err instanceof PortalNotFoundError) throw new ApiError(err.message, "NOT_FOUND", 404);
  throw err;
}

/**
 * SAP (Special Access Pass — early/overnight vehicle arrival) admin routes
 * (PLA-1202, gap G14).
 *
 * The portal feature (`apps/portal/src/app/admin/sap/*`) is admin-only with no
 * member-facing UI, so every route here requires an admin/super_admin member
 * token, mirroring that surface rather than opening a member-read tier.
 *
 * Scope (ADR-132): each route takes `eventId` or `year`. Neither means the
 * org's active camp year (409 when none is configured), which then resolves like
 * a year-only call: a year with exactly one event reads and writes that event's
 * rows, a year with none keeps the annual rows, and a year with several is 409
 * EVENT_REQUIRED. A foreign event is 404. Id-keyed writes (PATCH/DELETE) reach an
 * annual row unless a scope is sent. Domain logic lives in
 * `@playa-os/portal-data/queries/sap` (ADR-054, PLA-903) — no org-scoped Drizzle here.
 *
 * Writes resolve their scope with `access: "write"` (ADR-128/132): an archived event is 403
 * EVENT_READ_ONLY. An id-keyed write without a scope matches only annual (`event_id IS NULL`) rows,
 * and with one it matches only the resolved event's rows, so the resolver check covers every row
 * a write can reach.
 */

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("SapError");

const notFound404 = {
  content: { "application/json": { schema: ErrorSchema } },
  description: "Event not found, or the record is not in the selected scope",
};
const scopeConflict409 = eventRequiredOrConflict409(ErrorSchema, "No active camp year");

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope or not an admin" },
  429: rateLimit429(ErrorSchema),
};
const writeAuthResponses = {
  ...authResponses,
  403: eventReadOnlyOrForbidden403(ErrorSchema, "Insufficient scope or not an admin"),
};

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
  .refine((value) => {
    // The regex only checks shape — `2026-02-30` and `2026-13-01` pass it and would
    // otherwise reach the Postgres `date` column as an unhandled 500. Reject any
    // value that doesn't round-trip through Date, i.e. isn't a real calendar date.
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  }, "Invalid date");
const optionalNotesSchema = z.string().nullable().optional();

const SapAllocationSchema = z
  .object({
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the record is for; null on the annual path" }),
    totalAllocated: z.number().int(),
    notes: z.string().nullable(),
    totalAssigned: z.number().int(),
  })
  .openapi("SapAllocation");

const SapDayAllocationSchema = z
  .object({
    id: z.string().uuid(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the record is for; null on the annual path" }),
    accessDate: z.string(),
    slotsAvailable: z.number().int(),
    notes: z.string().nullable(),
  })
  .openapi("SapDayAllocation");

const SapDayAllocationListResponseSchema = z
  .object({ items: z.array(SapDayAllocationSchema) })
  .openapi("SapDayAllocationListResponse");

const SapAssignmentSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: "Event the record is for; null on the annual path" }),
    sapNumber: z.string().nullable(),
    vehicleDescription: z.string().nullable(),
    licensePlate: z.string().nullable(),
    arrivalDate: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .openapi("SapAssignment");

const SapAssignmentListResponseSchema = z
  .object({ items: z.array(SapAssignmentSchema) })
  .openapi("SapAssignmentListResponse");

/**
 * Resolve a request's SAP scope. Neither param: the active camp year (409 when none), then the resolver.
 * Writes pass `{ access: "write" }` so an archived event is 403 EVENT_READ_ONLY.
 */
async function resolveSapRequestScope(
  orgId: string,
  params: SapScope,
  options: EventScopeOptions = {},
): Promise<{ year: number; eventId?: string }> {
  let year = params.year;
  if (year === undefined && !params.eventId) {
    const configured = await configuredCampYear(orgId);
    if (configured === null) throw new ConflictError("No active camp year — set one in Bookkeeping first");
    year = configured;
  }
  const scope = await resolveYearedEventScope(orgId, { year, eventId: params.eventId }, options);
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

const getAllocationRoute = createRoute({
  method: "get",
  path: "/sap/allocation",
  tags: ["SAP"],
  summary: "Get the org's SAP allocation for an event or camp year",
  description:
    "Admin-only. Returns the scope's overall allocation (defaults to the active camp year) plus the number of SAPs already assigned. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: SapAllocationSchema } }, description: "Allocation summary" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: notFound404,
    409: scopeConflict409,
    ...authResponses,
  },
});

const updateAllocationRoute = createRoute({
  method: "put",
  path: "/sap/allocation",
  tags: ["SAP"],
  summary: "Update the org's SAP allocation for an event or camp year",
  description:
    "Admin-only. Creates the allocation row if it does not yet exist. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            totalAllocated: z.coerce.number().int().min(0),
            notes: optionalNotesSchema,
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: SapAllocationSchema } }, description: "Updated allocation" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    404: notFound404,
    409: eventRequiredOrConflict409(ErrorSchema, "No active camp year, or a concurrent allocation insert"),
    ...writeAuthResponses,
  },
});

const listDayAllocationsRoute = createRoute({
  method: "get",
  path: "/sap/day-allocations",
  tags: ["SAP"],
  summary: "List SAP day allocations for an event or camp year",
  description: "Admin-only. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: SapDayAllocationListResponseSchema } },
      description: "Day allocations",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: notFound404,
    409: scopeConflict409,
    ...authResponses,
  },
});

const upsertDayAllocationRoute = createRoute({
  method: "put",
  path: "/sap/day-allocations",
  tags: ["SAP"],
  summary: "Add or update a SAP day allocation",
  description:
    "Admin-only. Upserts by (event or year, accessDate) within the organization; reducing slots below the count already assigned for that day fails with 409. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            accessDate: dateSchema,
            slotsAvailable: z.coerce.number().int().min(0),
            notes: optionalNotesSchema,
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: SapDayAllocationSchema } },
      description: "Upserted day allocation",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    404: notFound404,
    409: eventRequiredOrConflict409(ErrorSchema, "No active camp year, or slots below assigned count"),
    ...writeAuthResponses,
  },
});

const listAssignmentsRoute = createRoute({
  method: "get",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "List SAP assignments for an event or camp year",
  description: "Admin-only. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: SapAssignmentListResponseSchema } }, description: "Assignments" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: notFound404,
    409: scopeConflict409,
    ...authResponses,
  },
});

const createAssignmentRoute = createRoute({
  method: "post",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Create a SAP assignment",
  description:
    "Admin-only. `userId` must be a member profile in this org and, for an event, a participant in it. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            userId: z.string().uuid(),
            sapNumber: z.string().nullable().optional(),
            vehicleDescription: z.string().nullable().optional(),
            licensePlate: z.string().nullable().optional(),
            arrivalDate: dateSchema.nullable().optional(),
            notes: optionalNotesSchema,
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: SapAssignmentSchema } }, description: "Created assignment" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Event not found, or member not found in this org or event",
    },
    409: eventRequiredOrConflict409(ErrorSchema, "No active camp year, day full, or duplicate assignment"),
    ...writeAuthResponses,
  },
});

const updateAssignmentRoute = createRoute({
  method: "patch",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Update a SAP assignment",
  description:
    "Admin-only. `assignmentId` is in the body. Send `eventId` (or a year that resolves to an event) to reach an event's assignment; without a scope only annual assignments match. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            ...eventScopeBody,
            assignmentId: z.string().uuid(),
            sapNumber: z.string().nullable().optional(),
            vehicleDescription: z.string().nullable().optional(),
            licensePlate: z.string().nullable().optional(),
            arrivalDate: dateSchema.nullable().optional(),
            notes: optionalNotesSchema,
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: SapAssignmentSchema } }, description: "Updated assignment" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event or assignment not found" },
    409: eventRequiredOrConflict409(ErrorSchema, "Day full or SAP number in use"),
    ...writeAuthResponses,
  },
});

const deleteAssignmentRoute = createRoute({
  method: "delete",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Delete a SAP assignment",
  description:
    "Admin-only. `assignmentId` is in the body. Send `eventId` (or a year that resolves to an event) to reach an event's assignment; without a scope only annual assignments match. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": { schema: z.object({ ...eventScopeBody, assignmentId: z.string().uuid() }) },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } }, description: "Deleted" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event or assignment not found" },
    409: eventRequired409,
    ...writeAuthResponses,
  },
});

export const sapRouter = new OpenAPIHono();

sapRouter.use("*", ...withApiKeyAndMember());

function assertAdmin(c: Context) {
  const member = requireMember(c);
  // Matches the portal's requireAdminContext: an admin/super_admin role alone isn't
  // enough if the profile itself isn't active — an inactive/pending profile that
  // still carries an admin role shouldn't be able to write SAP data over the API
  // when it couldn't do so through the portal.
  if (!isAdminMember(member) || !isActiveAdminProfileStatus(member.status ?? "")) {
    throw new ForbiddenError("Admin role required");
  }
}

sapRouter.openapi(
  getAllocationRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:read");
    assertAdmin(c);
    const scope = await resolveSapRequestScope(orgId, c.req.valid("query"));
    try {
      const allocation = await getSapAllocation(orgId, scope);
      return c.json(allocation, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  updateAllocationRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { year, eventId, ...input } = c.req.valid("json");
    const scope = await resolveSapRequestScope(orgId, { year, eventId }, { access: "write" });
    try {
      const allocation = await updateSapAllocation(orgId, { ...input, ...scope });
      return c.json(allocation, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  listDayAllocationsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:read");
    assertAdmin(c);
    const scope = await resolveSapRequestScope(orgId, c.req.valid("query"));
    try {
      const items = await listSapDayAllocations(orgId, scope);
      return c.json({ items }, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  upsertDayAllocationRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { year, eventId, ...input } = c.req.valid("json");
    const scope = await resolveSapRequestScope(orgId, { year, eventId }, { access: "write" });
    try {
      const row = await upsertSapDayAllocation(orgId, { ...input, ...scope });
      return c.json(row, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  listAssignmentsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:read");
    assertAdmin(c);
    const scope = await resolveSapRequestScope(orgId, c.req.valid("query"));
    try {
      const items = await listSapAssignments(orgId, scope);
      return c.json({ items }, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  createAssignmentRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { year, eventId, ...input } = c.req.valid("json");
    const scope = await resolveSapRequestScope(orgId, { year, eventId }, { access: "write" });
    try {
      const row = await createSapAssignment(orgId, { ...input, ...scope });
      return c.json(row, 201);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  updateAssignmentRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { assignmentId, year, eventId, ...input } = c.req.valid("json");
    const scope = await resolveOptionalEventScope(orgId, { year, eventId }, { access: "write" });
    try {
      const row = await updateSapAssignment(orgId, assignmentId, { ...input, ...scope });
      return c.json(row, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  deleteAssignmentRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { assignmentId, year, eventId } = c.req.valid("json");
    const scope = await resolveOptionalEventIdentity(orgId, { year, eventId }, { access: "write" });
    try {
      await deleteSapAssignment(orgId, assignmentId, scope);
      return c.json({ ok: true as const }, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

const dayId = z.object({ id: z.string().uuid() });
const dayMutationResponses = {
  200: { content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } }, description: "Saved" },
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid input" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event or day allocation not found" },
  409: eventRequiredOrConflict409(ErrorSchema, "Capacity conflict"),
  ...writeAuthResponses,
};
sapRouter.openapi(
  createRoute({
    method: "patch",
    path: "/sap/day-allocations/{id}",
    tags: ["SAP"],
    summary: "Update a day allocation by id",
    security: [{ apiKey: [], memberToken: [] }],
    request: {
      params: dayId,
      body: {
        required: true,
        content: {
          "application/json": {
            schema: z.object({
              ...eventScopeBody,
              slotsAvailable: z.number().int().min(0),
              notes: optionalNotesSchema,
            }),
          },
        },
      },
    },
    responses: dayMutationResponses,
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const { year, eventId, ...input } = c.req.valid("json");
    const scope = await resolveOptionalEventScope(orgId, { year, eventId }, { access: "write" });
    try {
      await updateSapDayAllocation(orgId, c.req.valid("param").id, { ...input, ...scope });
      return c.json({ ok: true as const }, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);
sapRouter.openapi(
  createRoute({
    method: "delete",
    path: "/sap/day-allocations/{id}",
    tags: ["SAP"],
    summary: "Remove a day allocation by id",
    description:
      "Send `eventId` (or a year that resolves to an event) to reach an event's day; without a scope only annual days match.",
    security: [{ apiKey: [], memberToken: [] }],
    request: { params: dayId, query: z.object(eventScopeQuery) },
    responses: dayMutationResponses,
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:write");
    assertAdmin(c);
    const scope = await resolveOptionalEventIdentity(orgId, c.req.valid("query"), { access: "write" });
    try {
      await deleteSapDayAllocation(orgId, c.req.valid("param").id, scope);
      return c.json({ ok: true as const }, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

sapRouter.openapi(
  createRoute({
    method: "get",
    path: "/sap/roster",
    tags: ["SAP"],
    summary: "Read members and build arrival dates for the SAP planner",
    description:
      "For an event, its participants with the event's build arrival date; for a year with no event, every member with that year's arrival.",
    security: [{ apiKey: [], memberToken: [] }],
    request: { query: z.object(eventScopeQuery) },
    responses: {
      200: {
        content: {
          "application/json": {
            schema: z.array(
              z.object({
                id: z.string(),
                name: z.string().nullable(),
                email: z.string().nullable(),
                role: z.string().nullable(),
                status: z.string().nullable(),
                buildArrivalDate: z.string().nullable(),
              }),
            ),
          },
        },
        description: "Camp roster",
      },
      400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
      404: notFound404,
      409: scopeConflict409,
      ...authResponses,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "sap:read");
    requireApiScope(c, "members:read");
    assertAdmin(c);
    const scope = await resolveSapRequestScope(orgId, c.req.valid("query"));
    try {
      return c.json(await getSapRoster(orgId, scope), 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);
