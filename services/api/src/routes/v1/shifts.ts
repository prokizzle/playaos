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
  ShiftCapacityBelowSignupsError,
  ShiftParticipationRequiredError,
  setShiftPublished,
  type Tx,
  updateShift,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { loadShiftEventParticipation } from "@playa-os/portal-data/shifts/event-participation";
import {
  eventWindowMessage,
  firstDateOutsideEventWindow,
  loadEventShiftWindow,
} from "@playa-os/portal-data/shifts/event-window";
import type { ShiftScope } from "@playa-os/portal-data/shifts/scope";
import { cancelShiftSignup, isNotParticipantError, signUpForShift } from "@playa-os/portal-data/shifts/signup";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import {
  ApiError,
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  NotFoundError,
  NotParticipantError,
  ValidationError,
} from "../../lib/errors";
import {
  EventRequiredErrorSchema,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { assertRowEventWritable } from "../../lib/event-writable";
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

const EVENT_ID_FIELD = "Canonical event the shift belongs to, or null for an annual (untagged) shift";
/** How the shift list reads choose rows (ADR-132), shared by GET /shifts and GET /shifts/admin. */
const LIST_SCOPE_NOTE =
  "Scope with `eventId` or `year` (ADR-132): an event reads only its own shifts, and a year with no event reads that year's untagged (`event_id IS NULL`) shifts. With neither, the read stays org-wide across every year and event, a documented exception like the dues definitions list. An unknown event is 404, a year that disagrees with eventId is 400, and a year matching several events fails with 409 EVENT_REQUIRED.";

const ShiftSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    shiftDate: z.string(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: EVENT_ID_FIELD }),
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
    eventId: z.string().uuid().nullable().openapi({ description: EVENT_ID_FIELD }),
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
    year: z.number().int().openapi({
      description:
        "Year the shift belongs to. Without eventId it also scopes the shift: a year matching one event tags the shift with it, and a year matching several fails with EVENT_REQUIRED.",
    }),
    eventId: eventScopeBody.eventId.openapi({
      description:
        "Canonical event to create the shift in. Must agree with year, and shiftDate must fall in that year.",
    }),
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
    eventId: eventScopeBody.eventId.openapi({
      description:
        "Guard only: update the shift only when it belongs to this event, else 404. Never moves the shift to another event. When year is also sent it must agree with the event.",
    }),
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

/** Responses for a shift write by id: adds 403 EVENT_READ_ONLY when the shift's event is archived. */
const writeErrorResponses = {
  ...errorResponses,
  403: eventReadOnlyOrForbidden403(ErrorSchema, "Insufficient scope"),
} as const;

/**
 * Responses for a write that accepts an event scope: adds the scope 400/404, the 409 EVENT_REQUIRED
 * body, and 403 EVENT_READ_ONLY for an archived event.
 */
const scopedErrorResponses = {
  ...writeErrorResponses,
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid body or event scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Shift or event not found" },
  409: {
    content: { "application/json": { schema: z.union([ErrorSchema, EventRequiredErrorSchema]) } },
    description: "Conflict, or EVENT_REQUIRED when the year matches more than one event (resend with eventId)",
  },
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/shifts",
  tags: ["Shifts"],
  summary: "List shifts",
  description: `Returns shifts with their type and signup list. ${LIST_SCOPE_NOTE}`,
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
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
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid query or event scope" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    429: rateLimit429(ErrorSchema),
  },
});

const adminListRoute = createRoute({
  method: "get",
  path: "/shifts/admin",
  tags: ["Shifts"],
  summary: "List shifts for admin planner",
  description: `Admin projection including notes, assignments, and attendee dietary restrictions. Requires shifts:read, members:read, and an admin member token. ${LIST_SCOPE_NOTE}`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ ...eventScopeQuery, ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: AdminShiftListResponseSchema } },
      description: "Admin planner shifts",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid query or event scope" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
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
  description:
    "Admin-only. Creates a shift for the org. Requires the shifts:write scope. The shift is tagged with the resolved event (ADR-132): eventId, or the single event matching year. A year with no event creates an annual (untagged) shift; a year matching several events fails with 409 EVENT_REQUIRED and writes nothing. On the event path a shiftDate outside the event year is 400. An archived event is 403 EVENT_READ_ONLY, and an EVENT_REQUIRED list omits archived events.",
  security: [{ apiKey: [] }],
  request: {
    body: { content: { "application/json": { schema: CreateShiftSchema } }, required: true },
  },
  responses: {
    201: { content: { "application/json": { schema: ShiftSchema } }, description: "Created shift" },
    ...scopedErrorResponses,
  },
});

const updateRouteDef = createRoute({
  method: "patch",
  path: "/shifts/{id}",
  tags: ["Shifts"],
  summary: "Update a shift",
  description:
    "Admin-only. Updates a shift's mutable fields. Requires the shifts:write scope. `eventId` is a guard (ADR-132): a shift outside that event is 404, an unknown event is 404, and the shift's event is never changed. An event-tagged shift stays in its event's year: a shiftDate or year change that moves it out is 400, with or without eventId. A shift of an archived event is 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [] }],
  request: {
    params: shiftIdParam,
    body: { content: { "application/json": { schema: UpdateShiftSchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Updated shift" },
    ...scopedErrorResponses,
  },
});

const publishRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/publish",
  tags: ["Shifts"],
  summary: "Publish a shift",
  description:
    "Admin-only. Sets isPublished=true. Requires the shifts:write scope. A shift of an archived event is 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Published shift" },
    ...writeErrorResponses,
  },
});

const unpublishRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/unpublish",
  tags: ["Shifts"],
  summary: "Unpublish a shift",
  description:
    "Admin-only. Sets isPublished=false. Requires the shifts:write scope. A shift of an archived event is 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: { content: { "application/json": { schema: ShiftSchema } }, description: "Unpublished shift" },
    ...writeErrorResponses,
  },
});

const deleteRouteDef = createRoute({
  method: "delete",
  path: "/shifts/{id}",
  tags: ["Shifts"],
  summary: "Delete a shift",
  description:
    "Admin-only. Deletes a shift and its signups. Requires the shifts:write scope. A shift of an archived event is 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [] }],
  request: { params: shiftIdParam },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.literal(true) }) } },
      description: "Deleted",
    },
    ...writeErrorResponses,
  },
});

const assignRouteDef = createRoute({
  method: "post",
  path: "/shifts/{id}/assign",
  tags: ["Shifts"],
  summary: "Assign a member to a shift",
  description:
    "Requires the shifts:write scope and a member token. An admin force-assigns any member (recorded as force_assigned). A non-admin member may only name themselves; that path mirrors embed `/shifts/signup` (waitlists when full, never force_assigned). A shift of an archived event is 403 EVENT_READ_ONLY on both paths.",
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
    403: eventReadOnlyOrForbidden403(
      ErrorSchema,
      "Insufficient scope, or NOT_PARTICIPANT: the shift belongs to an event the member does not participate in",
    ),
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
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Insufficient scope, or the signup is not the member's"),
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

/** Map a resolved request scope to the portal-data shift scope. */
function toShiftScope(scope: Awaited<ReturnType<typeof resolveYearedEventScope>>): ShiftScope {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/**
 * List filters for a shift read, resolved after authorization so an unauthorized caller learns
 * nothing about events. Neither param keeps the org-wide read (Q1, documented in LIST_SCOPE_NOTE);
 * the event path keys on `event_id`, and the annual path reads that year's untagged rows.
 */
async function listScopeFilters(
  orgId: string,
  params: { year?: number; eventId?: string },
): Promise<{ eventId?: string | null; year?: number }> {
  if (params.year === undefined && params.eventId === undefined) return {};
  // eventId alone only needs the event to exist in this org; an undated event is still readable.
  if (params.year === undefined) {
    const resolved = await resolveRequestEventScope(orgId, params);
    return resolved.kind === "event" ? { eventId: resolved.event.id } : { year: resolved.year, eventId: null };
  }
  const scope = toShiftScope(await resolveYearedEventScope(orgId, params));
  return scope.eventId ? { eventId: scope.eventId } : { year: scope.year, eventId: null };
}

shiftsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:read");
    const { year, eventId, fromDate, toDate, publishedOnly, openOnly, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scopeFilters = await listScopeFilters(orgId, { year, eventId });
    const rows = await listShifts(orgId, {
      ...scopeFilters,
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
          eventId: row.eventId,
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
  },
  rejectInvalidScopeParams,
);

shiftsRouter.openapi(
  adminListRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:read");
    requireApiScope(c, "members:read");
    requireAdminMember(c);
    const { year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scopeFilters = await listScopeFilters(orgId, { year, eventId });
    const rows = await listAdminShifts(orgId, { ...scopeFilters, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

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
    eventId: row.eventId,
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

/**
 * On the event path a shift's date must fall in the event's year (Q2) and inside its operational
 * window, main dates plus phases (ADR-128, playa-0i3qp.5); the annual path keeps today's rule.
 */
async function assertShiftDateInScope(tx: Tx, orgId: string, shiftDate: string, scope: ShiftScope): Promise<void> {
  if (!scope.eventId) return;
  if (Number(shiftDate.slice(0, 4)) !== scope.year)
    throw new ValidationError(`shiftDate ${shiftDate} is outside the event year ${scope.year}`, {
      shiftDate: "Outside the event year",
    });
  await assertShiftDateInEventWindow(tx, orgId, shiftDate, scope.eventId);
}

/**
 * A tagged shift's date must sit inside its event's window; an undated event has none. Runs in the
 * shift write's transaction, which then holds the event row FOR SHARE until it commits.
 */
async function assertShiftDateInEventWindow(tx: Tx, orgId: string, shiftDate: string, eventId: string): Promise<void> {
  const window = await loadEventShiftWindow(tx, orgId, eventId);
  if (firstDateOutsideEventWindow([shiftDate], window) === undefined || !window) return;
  throw new ValidationError(eventWindowMessage(shiftDate, window), { shiftDate: "Outside the event dates" });
}

/**
 * An event-tagged shift stays in its event's year (Q2, same rule as POST): when a PATCH changes
 * shiftDate or year, the resulting shiftDate year and year must both equal the event's year. The
 * event's year is its start year; an undated event takes the shift's year, as on create. Untagged
 * shifts keep today's rule. Reads the shift org-scoped to learn its event; PATCH never writes event_id.
 */
async function assertUpdateStaysInEventYear(
  tx: Tx,
  orgId: string,
  id: string,
  input: { shiftDate?: string; year?: number },
  guardEvent?: { id: string; startDate: string | null },
): Promise<void> {
  if (input.shiftDate === undefined && input.year === undefined) return;
  const current = await getShiftById(id, orgId, tx);
  if (!current) throw new NotFoundError("Shift", id);
  if (!current.eventId) return;
  // A guard naming another event reads as not found, like the locked-row check in updateShift.
  if (guardEvent && guardEvent.id !== current.eventId) throw new NotFoundError("Shift", id);
  const event = guardEvent ?? (await shiftEvent(tx, orgId, current.eventId));
  const year = input.year ?? current.year;
  const eventYear = event.startDate ? Number(event.startDate.slice(0, 4)) : year;
  const shiftDate = input.shiftDate ?? current.shiftDate;
  const fields: Record<string, string> = {};
  if (year !== eventYear) fields.year = "Outside the event year";
  if (Number(shiftDate.slice(0, 4)) !== eventYear) fields.shiftDate = "Outside the event year";
  if (Object.keys(fields).length)
    throw new ValidationError(`An event shift must stay in the event year ${eventYear}`, fields);
  if (input.shiftDate !== undefined) await assertShiftDateInEventWindow(tx, orgId, shiftDate, current.eventId);
}

/** A capacity below the seated signups is the caller's error (400), not a server fault. */
function capacityAsValidation(error: unknown): never {
  if (error instanceof ShiftCapacityBelowSignupsError) throw new ValidationError(error.message);
  throw error;
}

/**
 * The event a tagged shift belongs to; the shift's org owns it, so a miss is an integrity error.
 * Read on the caller's transaction: a second pooled connection here could exhaust the small pool.
 */
async function shiftEvent(tx: Tx, orgId: string, eventId: string): Promise<{ id: string; startDate: string | null }> {
  const event = await tx.query.events.findFirst({
    columns: { id: true, startDate: true },
    where: (row, { and, eq }) => and(eq(row.orgId, orgId), eq(row.id, eventId)),
  });
  if (!event) throw new Error(`Shift event ${eventId} did not resolve to an event`);
  return event;
}

/**
 * Refuse a write to a shift of an archived event (ADR-128/132); an annual shift passes, and a
 * missing shift falls through to the write's own 404. Inside the write's transaction the event row
 * stays FOR SHARE until commit; on `dbAdmin` (publish, unpublish, delete) it is a pre-check.
 */
async function assertShiftEventWritable(orgId: string, id: string, tx?: Tx): Promise<void> {
  const shift = await getShiftById(id, orgId, tx);
  if (shift) await assertRowEventWritable(tx ?? dbAdmin, orgId, shift.eventId);
}

shiftsRouter.openapi(
  createRouteDef,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:write");
    const body = c.req.valid("json");
    // `year` is required, so this never falls back to the configured year (and never the clock).
    const scope = toShiftScope(
      await resolveYearedEventScope(orgId, { year: body.year, eventId: body.eventId }, { access: "write" }),
    );
    // The window check and the insert share a transaction: events FOR SHARE, then the insert.
    const shift = await dbAdmin.transaction(async (tx) => {
      await assertShiftDateInScope(tx, orgId, body.shiftDate, scope);
      return createShift(orgId, { ...body, year: scope.year, eventId: scope.eventId ?? null }, tx);
    });
    if (!shift) throw new ConflictError("Failed to create shift");
    return c.json(serializeShift(shift), 201);
  },
  rejectInvalidScopeParams,
);

shiftsRouter.openapi(
  updateRouteDef,
  async (c) => {
    const { orgId } = requireApiScope(c, "shifts:write");
    const { id } = c.req.valid("param");
    const { eventId, ...input } = c.req.valid("json");
    if (eventId === undefined) {
      // Org FOR KEY SHARE first, then events FOR SHARE (archived check, window), then the shift lock
      // in updateShift: the lattice order participation confirmation also follows (org, then event).
      const shift = await dbAdmin
        .transaction(async (tx) => {
          await lockOrgKeyShare(tx, orgId);
          await assertShiftEventWritable(orgId, id, tx);
          await assertUpdateStaysInEventYear(tx, orgId, id, input);
          return updateShift(id, orgId, input, tx);
        })
        .catch(capacityAsValidation);
      if (!shift) throw new NotFoundError("Shift", id);
      return c.json(serializeShift(shift), 200);
    }
    // Guard only (Q4), resolved for reading: an unknown event or a disagreeing year fails here. A
    // missing shift, or one in another event, is a 404 before the archived check, so an archived
    // guard never turns a 404 into a 403. The locked row's event is compared again in updateShift.
    // event_id is never written.
    const scope = await resolveRequestEventScope(orgId, { eventId, year: input.year });
    const expectedEventId = scope.kind === "event" ? scope.event.id : eventId;
    const shift = await dbAdmin
      .transaction(async (tx) => {
        await lockOrgKeyShare(tx, orgId);
        const current = await getShiftById(id, orgId, tx);
        if (!current || current.eventId !== expectedEventId) return null;
        await assertRowEventWritable(tx, orgId, current.eventId);
        await assertUpdateStaysInEventYear(tx, orgId, id, input, scope.kind === "event" ? scope.event : undefined);
        return updateShift(id, orgId, input, tx, { expectedEventId });
      })
      .catch(capacityAsValidation);
    if (!shift) throw new NotFoundError("Shift", id);
    return c.json(serializeShift(shift), 200);
  },
  rejectInvalidScopeParams,
);

shiftsRouter.openapi(publishRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  await assertShiftEventWritable(orgId, id);
  const shift = await setShiftPublished(id, orgId, true);
  if (!shift) throw new NotFoundError("Shift", id);
  return c.json(serializeShift(shift), 200);
});

shiftsRouter.openapi(unpublishRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  await assertShiftEventWritable(orgId, id);
  const shift = await setShiftPublished(id, orgId, false);
  if (!shift) throw new NotFoundError("Shift", id);
  return c.json(serializeShift(shift), 200);
});

shiftsRouter.openapi(deleteRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:write");
  const { id } = c.req.valid("param");
  await assertShiftEventWritable(orgId, id);
  const deleted = await deleteShift(id, orgId);
  if (!deleted) throw new NotFoundError("Shift", id);
  return c.json({ id, deleted: true as const }, 200);
});

/**
 * An admin assignment to an event-tagged shift needs a writable (not archived) event and a
 * participating member (confirmed and not `not_attending`), the same rule as runShiftAdminWorkflow
 * assign_member. The participation FK only proves a row exists, so a pending or declined
 * participant would otherwise be assigned. A missing shift falls through to assignMemberToShift,
 * which reports it as 404. Runs before the assign `try`, whose catch rewrites every error to 409.
 */
async function assertAdminAssignable(orgId: string, shiftId: string, memberId: string): Promise<void> {
  const shift = await getShiftById(shiftId, orgId);
  if (!shift?.eventId) return;
  await assertRowEventWritable(dbAdmin, orgId, shift.eventId);
  const participation = await loadShiftEventParticipation(dbAdmin, orgId, shift.eventId, memberId);
  if (!participation.participates) throw new NotParticipantError();
}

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
      if (result.code === "not_participant") throw new NotParticipantError();
      if (result.code === "event_read_only") throw new EventReadOnlyError(result.error);
      if (result.code === "feature_disabled") throw new ForbiddenError(result.error);
      const status =
        result.code === "already_started" ||
        result.code === "not_published" ||
        result.code === "attendance_required" ||
        result.code === "outside_attendance"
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
  await assertAdminAssignable(orgId, id, memberId);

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
    if (isNotParticipantError(err) || err instanceof ShiftParticipationRequiredError) throw new NotParticipantError();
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
    if (result.code === "event_read_only") throw new EventReadOnlyError(result.error);
    if (result.code === "not_your_signup") throw new ForbiddenError(result.error);
    if (result.code === "signup_not_found") throw new NotFoundError("Signup");
    throw new ApiError(result.error, "UNKNOWN", 500);
  }
  return c.json(result.value, 200);
});
