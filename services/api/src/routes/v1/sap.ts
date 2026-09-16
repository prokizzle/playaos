import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { statusCountsAgainstAdminCap } from "@playa-os/db/plan-limits";
import {
  createSapAssignment,
  deleteSapAssignment,
  getSapAllocation,
  listSapAssignments,
  listSapDayAllocations,
  updateSapAllocation,
  updateSapAssignment,
  upsertSapDayAllocation,
} from "@playa-os/portal-data/queries/sap";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";
import type { Context } from "hono";

import { ApiError, ConflictError, ForbiddenError, ValidationError } from "../../lib/errors";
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
 * token, mirroring that surface rather than opening a member-read tier. Year
 * is always the org's active camp year (`requireActiveSapYear`), never
 * caller-supplied — this matches the V3 behavior in the existing server
 * actions. Domain logic lives in `@playa-os/portal-data/queries/sap`
 * (ADR-054, PLA-903) — no org-scoped Drizzle here.
 */

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("SapError");

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope or not an admin" },
  429: rateLimit429(ErrorSchema),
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
    totalAllocated: z.number().int(),
    notes: z.string().nullable(),
    totalAssigned: z.number().int(),
  })
  .openapi("SapAllocation");

const SapDayAllocationSchema = z
  .object({
    id: z.string().uuid(),
    year: z.number().int(),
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

const getAllocationRoute = createRoute({
  method: "get",
  path: "/sap/allocation",
  tags: ["SAP"],
  summary: "Get the org's SAP allocation for the active camp year",
  description:
    "Admin-only. Returns the active-year overall allocation plus the number of SAPs already assigned. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: SapAllocationSchema } }, description: "Allocation summary" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "No active camp year" },
    ...authResponses,
  },
});

const updateAllocationRoute = createRoute({
  method: "put",
  path: "/sap/allocation",
  tags: ["SAP"],
  summary: "Update the org's SAP allocation for the active camp year",
  description:
    "Admin-only. Creates the allocation row if it does not yet exist. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({ totalAllocated: z.coerce.number().int().min(0), notes: optionalNotesSchema }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: SapAllocationSchema } }, description: "Updated allocation" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "No active camp year, or allocation held by another org",
    },
    ...authResponses,
  },
});

const listDayAllocationsRoute = createRoute({
  method: "get",
  path: "/sap/day-allocations",
  tags: ["SAP"],
  summary: "List SAP day allocations for the active camp year",
  description: "Admin-only. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: SapDayAllocationListResponseSchema } },
      description: "Day allocations",
    },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "No active camp year" },
    ...authResponses,
  },
});

const upsertDayAllocationRoute = createRoute({
  method: "put",
  path: "/sap/day-allocations",
  tags: ["SAP"],
  summary: "Add or update a SAP day allocation",
  description:
    "Admin-only. Upserts by (active year, accessDate). `sap_day_allocations` has a global UNIQUE(year, access_date) with no org_id, so a date already held by another org fails closed with 409; reducing slots below the count already assigned for that day also fails with 409. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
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
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "No active camp year, cross-org date collision, or slots below assigned count",
    },
    ...authResponses,
  },
});

const listAssignmentsRoute = createRoute({
  method: "get",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "List SAP assignments for the active camp year",
  description: "Admin-only. Requires sap:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: SapAssignmentListResponseSchema } }, description: "Assignments" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "No active camp year" },
    ...authResponses,
  },
});

const createAssignmentRoute = createRoute({
  method: "post",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Create a SAP assignment",
  description:
    "Admin-only. `userId` must be a member profile in this org. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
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
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found in this org" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "No active camp year" },
    ...authResponses,
  },
});

const updateAssignmentRoute = createRoute({
  method: "patch",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Update a SAP assignment",
  description: "Admin-only. `assignmentId` is in the body. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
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
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
    ...authResponses,
  },
});

const deleteAssignmentRoute = createRoute({
  method: "delete",
  path: "/sap/assignments",
  tags: ["SAP"],
  summary: "Delete a SAP assignment",
  description: "Admin-only. `assignmentId` is in the body. Requires sap:write, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: { "application/json": { schema: z.object({ assignmentId: z.string().uuid() }) } },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } }, description: "Deleted" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
    ...authResponses,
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
  if (!isAdminMember(member) || !statusCountsAgainstAdminCap(member.status ?? "")) {
    throw new ForbiddenError("Admin role required");
  }
}

sapRouter.openapi(getAllocationRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:read");
  assertAdmin(c);
  try {
    const allocation = await getSapAllocation(orgId);
    return c.json(allocation, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(updateAllocationRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:write");
  assertAdmin(c);
  try {
    const allocation = await updateSapAllocation(orgId, c.req.valid("json"));
    return c.json(allocation, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(listDayAllocationsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:read");
  assertAdmin(c);
  try {
    const items = await listSapDayAllocations(orgId);
    return c.json({ items }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(upsertDayAllocationRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:write");
  assertAdmin(c);
  try {
    const row = await upsertSapDayAllocation(orgId, c.req.valid("json"));
    return c.json(row, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(listAssignmentsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:read");
  assertAdmin(c);
  try {
    const items = await listSapAssignments(orgId);
    return c.json({ items }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(createAssignmentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:write");
  assertAdmin(c);
  try {
    const row = await createSapAssignment(orgId, c.req.valid("json"));
    return c.json(row, 201);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(updateAssignmentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:write");
  assertAdmin(c);
  const { assignmentId, ...input } = c.req.valid("json");
  try {
    const row = await updateSapAssignment(orgId, assignmentId, input);
    return c.json(row, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

sapRouter.openapi(deleteAssignmentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "sap:write");
  assertAdmin(c);
  const { assignmentId } = c.req.valid("json");
  try {
    await deleteSapAssignment(orgId, assignmentId);
    return c.json({ ok: true as const }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});
