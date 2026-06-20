import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignMemberToShift,
  createShift,
  deleteShift,
  getProfileById,
  getShiftById,
  listShifts,
  setShiftPublished,
  updateShift,
} from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/** Shift signup roles permitted by the DB `shift_signups_role_check` constraint. */
const SIGNUP_ROLES = [
  "lead",
  "grill_master",
  "batter_maker",
  "fluffer",
  "volunteer",
  "water",
  "pump_trucks",
  "placement",
  "power_hookup",
  "burn_barrel",
  "compost_recycling",
] as const;

const ShiftSignupSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    status: z.string().nullable(),
    role: z.string().nullable(),
  })
  .openapi("ShiftSignup");

const ShiftTypeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
  })
  .openapi("ShiftType");

const ShiftSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    shiftDate: z.string(),
    year: z.number().int(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    maxSlots: z.number().nullable(),
    isPublished: z.boolean().nullable(),
    shiftType: ShiftTypeSchema.nullable(),
    shiftSignups: z.array(ShiftSignupSchema),
  })
  .openapi("Shift");

const ShiftListResponseSchema = paginatedResponse(ShiftSchema, "ShiftListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ShiftError");

const CreateShiftSchema = z
  .object({
    shiftTypeId: z.string().uuid().openapi({ description: "Shift type ID (uuid)" }),
    shiftDate: z.string().openapi({ description: "Shift date (YYYY-MM-DD)" }),
    year: z.number().int().openapi({ description: "Year the shift belongs to" }),
    startTime: z.string().nullish().openapi({ description: "Start time (HH:MM[:SS])" }),
    endTime: z.string().nullish().openapi({ description: "End time (HH:MM[:SS])" }),
    maxSlots: z.number().int().nullish().openapi({ description: "Capacity; null for unlimited" }),
    notes: z.string().nullish().openapi({ description: "Free-text notes" }),
    isPublished: z.boolean().optional().openapi({ description: "Whether members can see/sign up" }),
  })
  .openapi("CreateShift");

const UpdateShiftSchema = z
  .object({
    shiftTypeId: z.string().uuid().optional(),
    shiftDate: z.string().optional(),
    year: z.number().int().optional(),
    startTime: z.string().nullish(),
    endTime: z.string().nullish(),
    maxSlots: z.number().int().nullish(),
    notes: z.string().nullish(),
    isPublished: z.boolean().optional(),
  })
  .openapi("UpdateShift");

const AssignShiftSchema = z
  .object({
    memberId: z.string().uuid().openapi({ description: "Member profile ID (uuid) to assign" }),
    role: z.enum(SIGNUP_ROLES).optional().openapi({ description: "Signup role (defaults to volunteer)" }),
  })
  .openapi("AssignShift");

const RosterSchema = z
  .object({
    shiftId: z.string(),
    capacity: z.number().int().nullable(),
    filled: z.number().int(),
    slotsRemaining: z.number().int().nullable(),
    signups: z.array(ShiftSignupSchema),
  })
  .openapi("ShiftRoster");

const shiftIdParam = z.object({ id: z.string().uuid().openapi({ description: "Shift ID (uuid)" }) });

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Shift not found" },
  409: { content: { "application/json": { schema: ErrorSchema } }, description: "Conflict" },
  429: rateLimit429(ErrorSchema),
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/shifts",
  tags: ["Shifts"],
  summary: "List shifts",
  description: "Returns shifts with their type and signup list.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
      fromDate: z.string().optional().openapi({ description: "Filter from date (YYYY-MM-DD)" }),
      toDate: z.string().optional().openapi({ description: "Filter to date (YYYY-MM-DD)" }),
      // Explicit "true"/"false" rather than z.coerce.boolean(), which treats any non-empty
      // string (including "false") as true — so ?publishedOnly=false would wrongly filter.
      publishedOnly: z.enum(["true", "false"]).optional().openapi({ description: "Only return published shifts" }),
      openOnly: z
        .enum(["true", "false"])
        .optional()
        .openapi({ description: "Only return shifts with available slots" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: ShiftListResponseSchema } },
      description: "List of shifts",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/shifts",
  tags: ["Shifts"],
  summary: "Create a shift",
  description: "Admin-only. Creates a shift for the org. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: {
    body: { content: { "application/json": { schema: CreateShiftSchema } }, required: true },
  },
  responses: {
    201: { content: { "application/json": { schema: ShiftSchema } }, description: "Created shift" },
    ...errorResponses,
  },
});

const updateRouteDef = createRoute({
  method: "patch",
  path: "/shifts/{id}",
  tags: ["Shifts"],
  summary: "Update a shift",
  description: "Admin-only. Updates a shift's mutable fields. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: {
    params: shiftIdParam,
    body: { content: { "application/json": { schema: UpdateShiftSchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Updated shift" },
    ...errorResponses,
  },
});

const publishRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/publish",
  tags: ["Shifts"],
  summary: "Publish a shift",
  description: "Admin-only. Sets isPublished=true. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Published shift" },
    ...errorResponses,
  },
});

const unpublishRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/unpublish",
  tags: ["Shifts"],
  summary: "Unpublish a shift",
  description: "Admin-only. Sets isPublished=false. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Unpublished shift" },
    ...errorResponses,
  },
});

const deleteRouteDef = createRoute({
  method: "delete",
  path: "/shifts/{id}",
  tags: ["Shifts"],
  summary: "Delete a shift",
  description: "Admin-only. Deletes a shift and its signups. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.literal(true) }) } },
      description: "Deleted",
    },
    ...errorResponses,
  },
});

const assignRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/assign",
  tags: ["Shifts"],
  summary: "Assign a member to a shift",
  description:
    "Admin-only. Manually assigns a member to a shift (force_assigned signup). Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: {
    params: shiftIdParam,
    body: { content: { "application/json": { schema: AssignShiftSchema } }, required: true },
  },
  responses: {
    201: {
      content: {
        "application/json": { schema: z.object({ id: z.string(), shiftId: z.string(), memberId: z.string() }) },
      },
      description: "Member assigned",
    },
    ...errorResponses,
  },
});

const rosterRouteDef = createRoute({
  method: "get",
  path: "/shifts/{id}/roster",
  tags: ["Shifts"],
  summary: "Get a shift roster",
  description: "Admin-only. Lists signed-up members and coverage stats. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: RosterSchema } }, description: "Shift roster + coverage" },
    ...errorResponses,
  },
});

export const shiftsRouter = new OpenAPIHono();

shiftsRouter.use("*", ...withApiKey());

shiftsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  const { year, fromDate, toDate, publishedOnly, openOnly, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listShifts(orgId, {
    year,
    fromDate,
    toDate,
    publishedOnly: publishedOnly === "true",
    openOnly: openOnly === "true",
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        shiftDate: row.shiftDate,
        year: row.year,
        startTime: row.startTime,
        endTime: row.endTime,
        maxSlots: row.maxSlots,
        isPublished: row.isPublished,
        shiftType: row.shiftType,
        shiftSignups: row.shiftSignups,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

/** Map a `getShiftById`-shaped row to the `ShiftSchema` response body. */
function serializeShift(row: NonNullable<Awaited<ReturnType<typeof getShiftById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    shiftDate: row.shiftDate,
    year: row.year,
    startTime: row.startTime,
    endTime: row.endTime,
    maxSlots: row.maxSlots,
    isPublished: row.isPublished,
    shiftType: row.shiftType,
    shiftSignups: row.shiftSignups.map((s) => ({ id: s.id, userId: s.userId, status: s.status, role: s.role })),
  };
}

shiftsRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const body = c.req.valid("json");
  const shift = await createShift(orgId, body);
  if (!shift) throw new ConflictError("Failed to create shift");
  return c.json(serializeShift(shift), 201);
});

shiftsRouter.openapi(updateRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const shift = await updateShift(id, orgId, body);
  if (!shift) throw new NotFoundError("Shift", id);
  return c.json(serializeShift(shift), 200);
});

shiftsRouter.openapi(publishRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const shift = await setShiftPublished(id, orgId, true);
  if (!shift) throw new NotFoundError("Shift", id);
  return c.json(serializeShift(shift), 200);
});

shiftsRouter.openapi(unpublishRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const shift = await setShiftPublished(id, orgId, false);
  if (!shift) throw new NotFoundError("Shift", id);
  return c.json(serializeShift(shift), 200);
});

shiftsRouter.openapi(deleteRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const deleted = await deleteShift(id, orgId);
  if (!deleted) throw new NotFoundError("Shift", id);
  return c.json({ id, deleted: true as const }, 200);
});

shiftsRouter.openapi(assignRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const { memberId, role } = c.req.valid("json");
  // Validate the member profile belongs to this org before writing a signup
  // row that FK-references it — a cross-org memberId would otherwise leak (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) throw new NotFoundError("Member", memberId);
  try {
    const { id: signupId } = await assignMemberToShift({ orgId, shiftId: id, userId: memberId, role });
    return c.json({ id: signupId, shiftId: id, memberId }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to assign member";
    if (message === "Shift not found") throw new NotFoundError("Shift", id);
    throw new ConflictError(message);
  }
});

shiftsRouter.openapi(rosterRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  const shift = await getShiftById(id, orgId);
  if (!shift) throw new NotFoundError("Shift", id);
  const signups = shift.shiftSignups.map((s) => ({ id: s.id, userId: s.userId, status: s.status, role: s.role }));
  const filled = signups.length;
  return c.json(
    {
      shiftId: shift.id,
      capacity: shift.maxSlots,
      filled,
      slotsRemaining: shift.maxSlots == null ? null : Math.max(0, shift.maxSlots - filled),
      signups,
    },
    200,
  );
});
