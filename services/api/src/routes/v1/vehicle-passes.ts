import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getVehiclePassById, InvalidMemberError, listEventTicketRows, listVehiclePasses } from "@playa-os/db";
import { writeYearTicketFields, type YearTicketFields } from "@playa-os/portal-data/participation/year-ticket-fields";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, isActiveAdminMember, requireMember, scopeToMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { eventPutQuery, resolveListScope, writeEventTicketFields } from "./shared/event-ticket-fields";
import { rateLimit429 } from "./shared/rate-limit-response";

const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass", "not_needed"] as const;

const VehiclePassSchema = z
  .object({
    id: z.string().openapi({
      description:
        "Annual rows: the member_camp_years id, usable with GET/PATCH /vehicle-passes/{id}. Event rows: the event participation id.",
    }),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    eventId: z
      .string()
      .uuid()
      .nullable()
      .openapi({ description: "The event this row belongs to; null for an annual (member_camp_years) row." }),
    vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).nullable(),
    vehiclePassConfirmation: z.string().nullable(),
  })
  .openapi("VehiclePass");

const VehiclePassListResponseSchema = paginatedResponse(VehiclePassSchema, "VehiclePassListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("VehiclePassError");

const vehiclePassIdParam = z.object({
  id: z.string().uuid().openapi({ description: "Vehicle-pass row ID (member_camp_years uuid)" }),
});

const listRoute = createRoute({
  method: "get",
  path: "/vehicle-passes",
  tags: ["Vehicle Passes"],
  summary: "List member vehicle pass statuses",
  description:
    "Returns vehicle-pass tracking rows per member/year. Requires the vehicle-passes:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none. Send `eventId` (or a `year` that matches one event) to list that event's participations; a `year` with no event lists annual rows; an ambiguous `year` is 409 EVENT_REQUIRED (ADR-132). With neither, the configured camp year is used the same way (its event, or its annual rows), so a list never mixes years or labels an event year's rows as annual.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).optional().openapi({ description: "Filter by status" }),
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: VehiclePassListResponseSchema } },
      description: "List of vehicle-pass rows",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid or mismatched scope" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/vehicle-passes/{id}",
  tags: ["Vehicle Passes"],
  summary: "Get a vehicle pass row",
  description: "Requires the vehicle-passes:read scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: vehiclePassIdParam },
  responses: {
    200: { content: { "application/json": { schema: VehiclePassSchema } }, description: "Vehicle-pass row" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Vehicle-pass row not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const UpdateVehiclePassBodySchema = z
  .object({
    vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).nullable().optional(),
    vehiclePassConfirmation: z.string().nullable().optional(),
  })
  .refine((value) => value.vehiclePassStatus !== undefined || value.vehiclePassConfirmation !== undefined, {
    message: "Provide vehiclePassStatus and/or vehiclePassConfirmation",
  })
  .openapi("UpdateVehiclePassBody");

const updateVehiclePassRoute = createRoute({
  method: "patch",
  path: "/vehicle-passes/{id}",
  tags: ["Vehicle passes"],
  summary: "Update a member's vehicle-pass status",
  description:
    "Admin-only. Updates the vehicle-pass status for the member's camp year. Requires vehicle-passes:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Vehicle-pass row ID (uuid)" }) }),
    body: { content: { "application/json": { schema: UpdateVehiclePassBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: VehiclePassSchema } }, description: "Updated vehicle-pass row" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Vehicle-pass row not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const upsertVehiclePassRoute = createRoute({
  method: "put",
  path: "/members/{memberId}/vehicle-passes/{year}",
  tags: ["Vehicle Passes"],
  summary: "Upsert a member's vehicle-passes for a camp year",
  description:
    "Admin-only. Legacy year path (ADR-132): a year with no event creates the camp-year row if missing; a year with exactly one event writes that event's participation like PUT /members/{memberId}/events/{eventId}/vehicle-passes; an ambiguous year is 409 EVENT_REQUIRED. Omitted fields stay unchanged.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid(), year: z.coerce.number().int().min(2000).max(2100) }),
    body: { content: { "application/json": { schema: UpdateVehiclePassBodySchema } }, required: true },
  },
  responses: {
    ...updateVehiclePassRoute.responses,
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    409: eventRequired409,
  },
});

const upsertEventVehiclePassRoute = createRoute({
  method: "put",
  path: "/members/{memberId}/events/{eventId}/vehicle-passes",
  tags: ["Vehicle Passes"],
  summary: "Update a member's vehicle pass for an event",
  description:
    "Admin-only. Writes the member's vehicle-pass fields for one event (ADR-132). Never creates a participation: a member with none in the event is 404 PARTICIPATION_NOT_FOUND. Omitted fields stay unchanged. An event with no start date or camp-year mapping takes an optional `year` label; without one it is 400, and a `year` that disagrees with a dated event is 400. Without `year`, the label is the event's camp year: its legacy camp-year mapping, else its start year.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid(), eventId: z.string().uuid() }),
    query: z.object(eventPutQuery),
    body: { content: { "application/json": { schema: UpdateVehiclePassBodySchema } }, required: true },
  },
  responses: { ...updateVehiclePassRoute.responses, 403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden") },
});

export const vehiclePassesRouter = new OpenAPIHono();

vehiclePassesRouter.use("*", ...withApiKeyAndMember());

function serializeVehiclePass(row: NonNullable<Awaited<ReturnType<typeof getVehiclePassById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    year: row.year,
    eventId: null,
    vehiclePassStatus: row.vehiclePassStatus,
    vehiclePassConfirmation: row.vehiclePassConfirmation,
  };
}

type EventTicketRow = Awaited<ReturnType<typeof listEventTicketRows>>[number];

function serializeEventVehiclePass(row: EventTicketRow, year: number) {
  return {
    id: row.participationId,
    orgId: row.orgId,
    userId: row.userId,
    year,
    eventId: row.eventId,
    vehiclePassStatus: row.vehiclePassStatus,
    vehiclePassConfirmation: row.vehiclePassConfirmation,
  };
}

/** Write an event's vehicle-pass fields and return the member's row in that event. */
async function writeEventVehiclePass(
  orgId: string,
  memberId: string,
  event: { id: string },
  year: number,
  fields: Parameters<typeof writeEventTicketFields>[3],
) {
  await writeEventTicketFields(orgId, memberId, event.id, fields);
  const [row] = await listEventTicketRows(orgId, event.id, { userId: memberId });
  if (!row) throw new NotFoundError("Member", memberId);
  return serializeEventVehiclePass(row, year);
}

vehiclePassesRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "vehicle-passes:read");
    const { year, eventId, vehiclePassStatus, userId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Member-scoped (PLA-1195): non-admins are pinned to their own rows, and see no draft event.
    const audience = isActiveAdminMember(requireMember(c)) ? "admin" : "member";
    const scope = await resolveListScope(orgId, { year, eventId }, audience);
    const filters = { vehiclePassStatus, userId: scopeToMember(c, userId), limit: limit + 1, offset };
    if (scope.kind === "event") {
      const rows = await listEventTicketRows(orgId, scope.event.id, filters);
      const page = paginate(rows, limit, offset);
      const data = page.data.map((row) => serializeEventVehiclePass(row, scope.year));
      return c.json({ data, nextCursor: page.nextCursor }, 200);
    }
    const rows = await listVehiclePasses(orgId, { ...filters, year: scope.year });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeVehiclePass), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

vehiclePassesRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vehicle-passes:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const pass = await getVehiclePassById(id, orgId);
  if (!pass || !canAccessMemberRow(member, pass.userId)) throw new NotFoundError("Vehicle pass", id);
  return c.json(serializeVehiclePass(pass), 200);
});

vehiclePassesRouter.openapi(updateVehiclePassRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vehicle-passes:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const row = await getVehiclePassById(id, orgId);
  if (!row) throw new NotFoundError("Vehicle pass", id);
  const fields: YearTicketFields = {};
  if (body.vehiclePassStatus !== undefined) fields.vehiclePassStatus = body.vehiclePassStatus;
  if (body.vehiclePassConfirmation !== undefined) fields.vehiclePassConfirmation = body.vehiclePassConfirmation;
  await writeYearTicketFields(orgId, row.userId, row.year, fields);
  const updated = await getVehiclePassById(id, orgId);
  if (!updated) throw new NotFoundError("Vehicle pass", id);
  return c.json(serializeVehiclePass(updated), 200);
});

vehiclePassesRouter.openapi(upsertVehiclePassRoute, async (c) => {
  const { orgId } = requireApiScope(c, "vehicle-passes:write");
  requireAdminMember(c);
  const { memberId, year } = c.req.valid("param");
  const fields = c.req.valid("json");
  const scope = await resolveRequestEventScope(orgId, { year }, { access: "write" });
  if (scope.kind === "event") {
    return c.json(await writeEventVehiclePass(orgId, memberId, scope.event, year, fields), 200);
  }
  try {
    const row = await writeYearTicketFields(orgId, memberId, year, fields);
    return c.json(serializeVehiclePass(row), 200);
  } catch (error) {
    if (error instanceof InvalidMemberError) throw new NotFoundError("Member", memberId);
    throw error;
  }
});

vehiclePassesRouter.openapi(
  upsertEventVehiclePassRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "vehicle-passes:write");
    requireAdminMember(c);
    const { memberId, eventId } = c.req.valid("param");
    const scope = await resolveYearedEventScope(
      orgId,
      { eventId, year: c.req.valid("query").year },
      { access: "write" },
    );
    if (scope.kind !== "event") throw new NotFoundError("Event", eventId);
    return c.json(await writeEventVehiclePass(orgId, memberId, scope.event, scope.year, c.req.valid("json")), 200);
  },
  rejectInvalidScopeParams,
);
