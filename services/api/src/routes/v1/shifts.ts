import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  assignMemberToShift,
  createShift,
  deleteShift,
  getProfileById,
  getShiftById,
  hasShiftStarted,
  listAdminShifts,
  listAdminShiftTypes,
  listShifts,
  resolveSelfSignupCapacity,
  setShiftPublished,
  updateShift,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { cancelShiftSignup, signUpForShift } from "@playa-os/portal-data/shifts/signup";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isAdminMember, requireMember, resolveMemberTarget } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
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
    canceledAt: z.string().nullable().optional(),
    waitlistedAt: z.string().nullable().optional(),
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
    maxSlots: z.number().nullable().openapi({
      description:
        "Stored capacity; null uses the self-service default, not unlimited capacity. Administrator assignment has a separate policy.",
    }),
    selfServiceOpen: z.boolean().openapi({
      description:
        "Whether the server-owned self-service time window is open. Publication, eligibility and capacity are separate checks.",
    }),
    selfSignupCapacity: z.number().int().openapi({
      description:
        "Effective capacity for the existing self-service signup and cancellation policy; not a universal mobile or administrator assignment limit.",
    }),
    isPublished: z.boolean().nullable(),
    shiftType: ShiftTypeSchema.nullable(),
    shiftSignups: z.array(ShiftSignupSchema),
  })
  .openapi("Shift");

const ShiftListResponseSchema = paginatedResponse(ShiftSchema, "ShiftListResponse");
const AdminShiftSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    shiftDate: z.string(),
    year: z.number().int(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    maxSlots: z.number().nullable(),
    notes: z.string().nullable(),
    isPublished: z.boolean().nullable(),
    shiftType: z
      .object({
        id: z.string(),
        name: z.string(),
        description: z.string().nullable(),
        durationHours: z.string().nullable(),
      })
      .nullable(),
    shiftSignups: z.array(
      z.object({
        id: z.string(),
        userId: z.string(),
        status: z.string().nullable(),
        role: z.string().nullable(),
        forceAssigned: z.boolean().nullable(),
        canceledAt: z.string().nullable(),
        waitlistedAt: z.string().nullable(),
        member: z
          .object({ id: z.string(), name: z.string().nullable(), dietaryRestrictions: z.array(z.string()).nullable() })
          .nullable(),
      }),
    ),
  })
  .openapi("AdminShift");
const AdminShiftListResponseSchema = paginatedResponse(AdminShiftSchema, "AdminShiftListResponse");
const AdminShiftTypeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    durationHours: z.string().nullable(),
  })
  .openapi("AdminShiftType");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ShiftError");

const CreateShiftSchema = z
  .object({
    shiftTypeId: z.string().uuid().openapi({ description: "Shift type ID (uuid)" }),
    shiftDate: z.string().openapi({ description: "Shift date (YYYY-MM-DD)" }),
    year: z.number().int().openapi({ description: "Year the shift belongs to" }),
    startTime: z.string().nullish().openapi({ description: "Start time (HH:MM[:SS])" }),
    endTime: z.string().nullish().openapi({ description: "End time (HH:MM[:SS])" }),
    maxSlots: z
      .number()
      .int()
      .nullish()
      .openapi({ description: "Stored capacity; null uses the self-service signup policy default" }),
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
    memberId: z.string().uuid().optional().openapi({
      description: "Member profile ID (uuid) to assign (defaults to the acting member; required for admin callers)",
    }),
    role: z.enum(SIGNUP_ROLES).optional().openapi({ description: "Signup role (defaults to volunteer)" }),
  })
  .openapi("AssignShift");

const RosterSchema = z
  .object({
    shiftId: z.string(),
    capacity: z.number().int().nullable().openapi({
      description: "Effective self-service signup capacity; administrator assignment has a separate policy.",
    }),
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
      openOnly: z.enum(["true", "false"]).optional().openapi({
        description:
          "Only return shifts with available self-service slots; null stored capacity uses the self-service default",
      }),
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

const adminListRoute = createRoute({
  method: "get",
  path: "/shifts/admin",
  tags: ["Shifts"],
  summary: "List shifts for admin planner",
  description:
    "Admin projection including notes, assignments, and attendee dietary restrictions. Requires shifts:read, members:read, and an admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().optional(), ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: AdminShiftListResponseSchema } },
      description: "Admin planner shifts",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

const adminTypesRoute = createRoute({
  method: "get",
  path: "/shifts/types",
  tags: ["Shifts"],
  summary: "List shift types for admin planner",
  description: "Admin-only list of shift types and durations. Requires shifts:read and an admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: z.array(AdminShiftTypeSchema) } }, description: "Shift types" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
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
    "Requires the shifts:write scope and a member token. An admin force-assigns any member (recorded as force_assigned). A non-admin member may only name themselves; that path mirrors embed `/shifts/signup` (waitlists when full, never force_assigned).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: shiftIdParam,
    body: { content: { "application/json": { schema: AssignShiftSchema } }, required: true },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            id: z.string(),
            shiftId: z.string(),
            memberId: z.string(),
            waitlisted: z.boolean(),
          }),
        },
      },
      description: "Member waitlisted (shift at capacity)",
    },
    201: {
      content: {
        "application/json": {
          schema: z.object({
            id: z.string(),
            shiftId: z.string(),
            memberId: z.string(),
            waitlisted: z.boolean().optional(),
          }),
        },
      },
      description: "Member assigned or signed up",
    },
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Self-signup rejected (shift started / unpublished), or an admin omitted memberId",
    },
    ...errorResponses,
  },
});

const cancelSignupRouteDef = createRoute({
  method: "delete",
  path: "/shifts/signups/{signupId}",
  tags: ["Shifts"],
  summary: "Cancel a shift signup",
  description:
    "Self-scoped cancel for the acting member's signup. Requires shifts:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ signupId: z.string().uuid() }) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ canceled: z.boolean(), promotedSignupId: z.string().nullable() }),
        },
      },
      description: "Canceled",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Shift already started" },
    ...errorResponses,
  },
});

const rosterRouteDef = createRoute({
  method: "get",
  path: "/shifts/{id}/roster",
  tags: ["Shifts"],
  summary: "Get a shift roster",
  description:
    "Lists signed-up members and coverage stats using effective self-service capacity, including the null-capacity default. Administrator assignment has a separate policy. Requires the shifts:write scope.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: RosterSchema } }, description: "Shift roster + coverage" },
    ...errorResponses,
  },
});

export const shiftsRouter = new OpenAPIHono();

// The schedule and shift CRUD stay org-level; POST /shifts/{id}/assign acts on a member and is member-scoped.
shiftsRouter.use("*", ...withApiKeyAndMember());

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
    nullCapacityDefault: resolveSelfSignupCapacity(null),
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
        selfSignupCapacity: resolveSelfSignupCapacity(row.maxSlots),
        selfServiceOpen: !hasShiftStarted(row),
        isPublished: row.isPublished,
        shiftType: row.shiftType,
        shiftSignups: row.shiftSignups,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

shiftsRouter.openapi(adminListRoute, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  requireApiScope(c, "members:read");
  requireAdminMember(c);
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listAdminShifts(orgId, { year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
});

shiftsRouter.openapi(adminTypesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  requireAdminMember(c);
  return c.json(await listAdminShiftTypes(orgId), 200);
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
    selfSignupCapacity: resolveSelfSignupCapacity(row.maxSlots),
    selfServiceOpen: !hasShiftStarted(row),
    isPublished: row.isPublished,
    shiftType: row.shiftType,
    shiftSignups: row.shiftSignups.map((s) => ({
      id: s.id,
      userId: s.userId,
      status: s.status,
      role: s.role,
      canceledAt: s.canceledAt,
      waitlistedAt: s.waitlistedAt,
    })),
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
  const { role } = c.req.valid("json");
  const actor = requireMember(c);
  // Member-scoped (PLA-1195): a member may only sign themselves up.
  const memberId = resolveMemberTarget(c, c.req.valid("json").memberId);
  // Validate the member profile belongs to this org before writing a signup
  // row that FK-references it — a cross-org memberId would otherwise leak (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) throw new NotFoundError("Member", memberId);

  if (!isAdminMember(actor)) {
    // Embed-parity self-signup (PLA-1203): waitlist when full, same gates as
    // `/api/embed/v1/shifts/signup`. Portal/MCP keep `signUpMemberForShift`.
    const result = await signUpForShift({
      db: dbAdmin,
      orgId,
      userId: memberId,
      shiftId: id,
      role,
    });
    if (!result.ok) {
      const status =
        result.code === "already_started" || result.code === "not_published"
          ? 400
          : result.code === "already_signed_up"
            ? 409
            : result.code === "shift_not_found"
              ? 404
              : 500;
      if (status === 500) throw new ApiError(result.error, "UNKNOWN", 500);
      if (status === 404) throw new NotFoundError("Shift", id);
      if (status === 409) throw new ConflictError(result.error);
      throw new ValidationError(result.error);
    }
    return c.json(
      { id: result.value.signupId, shiftId: id, memberId, waitlisted: result.value.waitlisted },
      result.value.waitlisted ? 200 : 201,
    );
  }

  requireAdminMember(c);

  try {
    const { id: signupId } = await assignMemberToShift({
      orgId,
      shiftId: id,
      userId: memberId,
      assignedByUserId: actor.profileId,
      role,
    });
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
  const signups = shift.shiftSignups.map((s) => ({
    id: s.id,
    userId: s.userId,
    status: s.status,
    role: s.role,
    canceledAt: s.canceledAt,
    waitlistedAt: s.waitlistedAt,
  }));
  const filled = shift.shiftSignups.filter((signup) => signup.canceledAt == null && signup.waitlistedAt == null).length;
  const capacity = resolveSelfSignupCapacity(shift.maxSlots);
  return c.json(
    {
      shiftId: shift.id,
      capacity,
      filled,
      slotsRemaining: Math.max(0, capacity - filled),
      signups,
    },
    200,
  );
});

shiftsRouter.openapi(cancelSignupRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const member = requireMember(c);
  const result = await cancelShiftSignup({
    db: dbAdmin,
    orgId,
    userId: member.profileId,
    signupId: c.req.valid("param").signupId,
  });
  if (!result.ok) {
    if (result.code === "shift_already_started") throw new ValidationError(result.error);
    if (result.code === "not_your_signup") throw new ForbiddenError(result.error);
    if (result.code === "signup_not_found") throw new NotFoundError("Signup");
    throw new ApiError(result.error, "UNKNOWN", 500);
  }
  return c.json(result.value, 200);
});
