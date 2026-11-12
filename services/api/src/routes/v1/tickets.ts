import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getTicketById, InvalidMemberError, listAdminTicketRows, listEventTicketRows, listTickets } from "@playa-os/db";
import { writeYearTicketFields, type YearTicketFields } from "@playa-os/portal-data/participation/year-ticket-fields";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError, ValidationError } from "../../lib/errors";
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

const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;
const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass", "not_needed"] as const;

const ROW_ID_DESCRIPTION =
  "Annual rows: the member_camp_years id, usable with GET/PATCH /tickets/{id}. Event rows: the event participation id.";
const ROW_EVENT_DESCRIPTION = "The event this row belongs to; null for an annual (member_camp_years) row.";

const TicketSchema = z
  .object({
    id: z.string().openapi({ description: ROW_ID_DESCRIPTION }),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: ROW_EVENT_DESCRIPTION }),
    ticketStatus: z.string().nullable(),
    ticketConfirmationNumber: z.string().nullable(),
    ticketNotes: z.string().nullable(),
    hasWillCallTicket: z.boolean().nullable(),
  })
  .openapi("Ticket");

const TicketListResponseSchema = paginatedResponse(TicketSchema, "TicketListResponse");
const AdminTicketRowSchema = z
  .object({
    id: z.string().openapi({ description: ROW_ID_DESCRIPTION }),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    eventId: z.string().uuid().nullable().openapi({ description: ROW_EVENT_DESCRIPTION }),
    participationStatus: z.string().nullable().openapi({
      description: "Event rows: the participation status (e.g. confirmed, pending). Null for annual rows.",
    }),
    attendanceResponse: z
      .string()
      .nullable()
      .openapi({ description: "Event rows: the participation's attendance response. Null for annual rows." }),
    ticketStatus: z.string().nullable(),
    ticketConfirmationNumber: z.string().nullable(),
    ticketNotes: z.string().nullable(),
    hasWillCallTicket: z.boolean().nullable(),
    vehiclePassStatus: z.enum(VEHICLE_PASS_STATUSES).nullable(),
    vehiclePassConfirmation: z.string().nullable(),
    member: z.object({ id: z.string(), name: z.string().nullable(), email: z.string().nullable() }).nullable(),
  })
  .openapi("AdminTicketRow");
const AdminTicketListResponseSchema = paginatedResponse(AdminTicketRowSchema, "AdminTicketListResponse");

const SCOPE_NOTE =
  "Send `eventId` (or a `year` that matches one event) to list that event's participations; a `year` with no event lists annual rows; an ambiguous `year` is 409 EVENT_REQUIRED (ADR-132). With neither, the configured camp year is used the same way (its event, or its annual rows), so a list never mixes years or labels an event year's rows as annual.";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("TicketError");

const ticketIdParam = z.object({
  id: z.string().uuid().openapi({ description: "Ticket row ID (member_camp_years uuid)" }),
});

const listRoute = createRoute({
  method: "get",
  path: "/tickets",
  tags: ["Tickets"],
  summary: "List member ticket statuses",
  description: `Returns Burning Man ticket tracking rows per member/year. Requires the tickets:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none. ${SCOPE_NOTE}`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      ticketStatus: z.enum(TICKET_STATUSES).optional().openapi({ description: "Filter by ticket status" }),
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: TicketListResponseSchema } }, description: "List of ticket rows" },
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
  path: "/tickets/{id}",
  tags: ["Tickets"],
  summary: "Get a ticket row",
  description: "Requires the tickets:read scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: ticketIdParam },
  responses: {
    200: { content: { "application/json": { schema: TicketSchema } }, description: "Ticket row" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Ticket row not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const adminListRoute = createRoute({
  method: "get",
  path: "/tickets/admin",
  tags: ["Tickets"],
  summary: "List admin ticket and vehicle-pass rows",
  description: `Admin projection for ticket tracking pages. Requires tickets:read, vehicle-passes:read, members:read, and an admin member token. ${SCOPE_NOTE}`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: AdminTicketListResponseSchema } },
      description: "Admin ticket rows",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid or mismatched scope" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    429: rateLimit429(ErrorSchema),
  },
});

const UpdateTicketBodySchema = z
  .object({
    ticketStatus: z.enum(TICKET_STATUSES).nullable().optional(),
    ticketConfirmationNumber: z.string().nullable().optional(),
  })
  .refine((v) => v.ticketStatus !== undefined || v.ticketConfirmationNumber !== undefined, {
    message: "Provide ticketStatus and/or ticketConfirmationNumber",
  })
  .openapi("UpdateTicketBody");

const updateTicketRoute = createRoute({
  method: "patch",
  path: "/tickets/{id}",
  tags: ["Tickets"],
  summary: "Update a member's ticket status",
  description:
    "Admin-only. Updates the ticket status/confirmation for the member's camp year. Requires tickets:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Ticket row ID (uuid)" }) }),
    body: { content: { "application/json": { schema: UpdateTicketBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: TicketSchema } }, description: "Updated ticket row" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Ticket row not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const upsertTicketRoute = createRoute({
  method: "put",
  path: "/members/{memberId}/tickets/{year}",
  tags: ["Tickets"],
  summary: "Upsert a member's tickets for a camp year",
  description:
    "Admin-only. Legacy year path (ADR-132): a year with no event creates the camp-year row if missing; a year with exactly one event writes that event's participation like PUT /members/{memberId}/events/{eventId}/tickets; an ambiguous year is 409 EVENT_REQUIRED. Omitted fields stay unchanged.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid(), year: z.coerce.number().int().min(2000).max(2100) }),
    body: { content: { "application/json": { schema: UpdateTicketBodySchema } }, required: true },
  },
  responses: {
    ...updateTicketRoute.responses,
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    409: eventRequired409,
  },
});

const upsertEventTicketRoute = createRoute({
  method: "put",
  path: "/members/{memberId}/events/{eventId}/tickets",
  tags: ["Tickets"],
  summary: "Update a member's tickets for an event",
  description:
    "Admin-only. Writes the member's ticket fields for one event (ADR-132). Never creates a participation: a member with none in the event is 404 PARTICIPATION_NOT_FOUND. Omitted fields stay unchanged. An event with no start date or camp-year mapping takes an optional `year` label; without one it is 400, and a `year` that disagrees with a dated event is 400. Without `year`, the label is the event's camp year: its legacy camp-year mapping, else its start year.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid(), eventId: z.string().uuid() }),
    query: z.object(eventPutQuery),
    body: { content: { "application/json": { schema: UpdateTicketBodySchema } }, required: true },
  },
  responses: { ...updateTicketRoute.responses, 403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden") },
});

export const ticketsRouter = new OpenAPIHono();

ticketsRouter.use("*", ...withApiKeyAndMember());

function serializeTicket(row: NonNullable<Awaited<ReturnType<typeof getTicketById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    year: row.year,
    eventId: null,
    ticketStatus: row.ticketStatus,
    ticketConfirmationNumber: row.ticketConfirmationNumber,
    ticketNotes: row.ticketNotes,
    hasWillCallTicket: row.hasWillCallTicket,
  };
}

type EventTicketRow = Awaited<ReturnType<typeof listEventTicketRows>>[number];

function serializeEventTicket(row: EventTicketRow, year: number) {
  return {
    id: row.participationId,
    orgId: row.orgId,
    userId: row.userId,
    year,
    eventId: row.eventId,
    ticketStatus: row.ticketStatus,
    ticketConfirmationNumber: row.ticketConfirmationNumber,
    ticketNotes: row.ticketNotes,
    hasWillCallTicket: row.hasWillCallTicket,
  };
}

/** Write an event's ticket fields and return the member's row in that event. */
async function writeEventTicket(
  orgId: string,
  memberId: string,
  event: { id: string },
  year: number,
  fields: Parameters<typeof writeEventTicketFields>[3],
) {
  await writeEventTicketFields(orgId, memberId, event.id, fields);
  const [row] = await listEventTicketRows(orgId, event.id, { userId: memberId });
  if (!row) throw new NotFoundError("Member", memberId);
  return serializeEventTicket(row, year);
}

ticketsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "tickets:read");
    const { year, eventId, ticketStatus, userId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Member-scoped (PLA-1195): non-admins are pinned to their own rows, and see no draft event.
    const audience = isActiveAdminMember(requireMember(c)) ? "admin" : "member";
    const scope = await resolveListScope(orgId, { year, eventId }, audience);
    const filters = { ticketStatus, userId: scopeToMember(c, userId), limit: limit + 1, offset };
    if (scope.kind === "event") {
      const rows = await listEventTicketRows(orgId, scope.event.id, filters);
      const page = paginate(rows, limit, offset);
      const data = page.data.map((row) => serializeEventTicket(row, scope.year));
      return c.json({ data, nextCursor: page.nextCursor }, 200);
    }
    const rows = await listTickets(orgId, { ...filters, year: scope.year });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeTicket), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

ticketsRouter.openapi(
  adminListRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "tickets:read");
    requireApiScope(c, "vehicle-passes:read");
    requireApiScope(c, "members:read");
    requireAdminMember(c);
    const { year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveListScope(orgId, { year, eventId }, "admin");
    if (scope.kind === "event") {
      const rows = await listEventTicketRows(orgId, scope.event.id, { limit: limit + 1, offset });
      const page = paginate(rows, limit, offset);
      const data = page.data.map((row) => ({
        ...serializeEventTicket(row, scope.year),
        participationStatus: row.participationStatus,
        attendanceResponse: row.attendanceResponse,
        vehiclePassStatus: row.vehiclePassStatus,
        vehiclePassConfirmation: row.vehiclePassConfirmation,
        member: { id: row.userId, name: row.name, email: row.email },
      }));
      return c.json({ data, nextCursor: page.nextCursor }, 200);
    }
    const rows = await listAdminTicketRows(orgId, { year: scope.year, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json(
      {
        data: page.data.map((row) => ({
          id: row.id,
          orgId: row.orgId,
          userId: row.userId,
          year: row.year,
          eventId: null,
          participationStatus: null,
          attendanceResponse: null,
          ticketStatus: row.ticketStatus,
          ticketConfirmationNumber: row.ticketConfirmationNumber,
          ticketNotes: row.ticketNotes,
          hasWillCallTicket: row.hasWillCallTicket,
          vehiclePassStatus: row.vehiclePassStatus,
          vehiclePassConfirmation: row.vehiclePassConfirmation,
          member: row.profile ? { id: row.userId, name: row.profile.name, email: row.profile.email } : null,
        })),
        nextCursor: page.nextCursor,
      },
      200,
    );
  },
  rejectInvalidScopeParams,
);

ticketsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const ticket = await getTicketById(id, orgId);
  if (!ticket || !canAccessMemberRow(member, ticket.userId)) throw new NotFoundError("Ticket", id);
  return c.json(serializeTicket(ticket), 200);
});

ticketsRouter.openapi(updateTicketRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const row = await getTicketById(id, orgId);
  if (!row) throw new NotFoundError("Ticket", id);
  const fields: YearTicketFields = {};
  if (body.ticketStatus !== undefined) fields.ticketStatus = body.ticketStatus;
  if (body.ticketConfirmationNumber !== undefined) fields.ticketConfirmationNumber = body.ticketConfirmationNumber;
  if (Object.keys(fields).length === 0) throw new ValidationError("No ticket fields to update");
  await writeYearTicketFields(orgId, row.userId, row.year, fields);
  const updated = await getTicketById(id, orgId);
  if (!updated) throw new NotFoundError("Ticket", id);
  return c.json(serializeTicket(updated), 200);
});

ticketsRouter.openapi(upsertTicketRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:write");
  requireAdminMember(c);
  const { memberId, year } = c.req.valid("param");
  const fields = c.req.valid("json");
  const scope = await resolveRequestEventScope(orgId, { year }, { access: "write" });
  if (scope.kind === "event") return c.json(await writeEventTicket(orgId, memberId, scope.event, year, fields), 200);
  try {
    const row = await writeYearTicketFields(orgId, memberId, year, fields);
    return c.json(serializeTicket(row), 200);
  } catch (error) {
    if (error instanceof InvalidMemberError) throw new NotFoundError("Member", memberId);
    throw error;
  }
});

ticketsRouter.openapi(
  upsertEventTicketRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "tickets:write");
    requireAdminMember(c);
    const { memberId, eventId } = c.req.valid("param");
    const scope = await resolveYearedEventScope(
      orgId,
      { eventId, year: c.req.valid("query").year },
      { access: "write" },
    );
    if (scope.kind !== "event") throw new NotFoundError("Event", eventId);
    return c.json(await writeEventTicket(orgId, memberId, scope.event, scope.year, c.req.valid("json")), 200);
  },
  rejectInvalidScopeParams,
);
