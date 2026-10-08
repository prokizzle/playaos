import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getTicketById,
  InvalidMemberError,
  listAdminTicketRows,
  listTickets,
  upsertMemberTicketFields,
} from "@playa-os/db";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;
const VEHICLE_PASS_STATUSES = ["need_pass", "have_pass", "not_needed"] as const;

const TicketSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    ticketStatus: z.string().nullable(),
    ticketConfirmationNumber: z.string().nullable(),
    ticketNotes: z.string().nullable(),
    hasWillCallTicket: z.boolean().nullable(),
  })
  .openapi("Ticket");

const TicketListResponseSchema = paginatedResponse(TicketSchema, "TicketListResponse");
const AdminTicketRowSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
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

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("TicketError");

const ticketIdParam = z.object({
  id: z.string().uuid().openapi({ description: "Ticket row ID (member_camp_years uuid)" }),
});

const listRoute = createRoute({
  method: "get",
  path: "/tickets",
  tags: ["Tickets"],
  summary: "List member ticket statuses",
  description:
    "Returns Burning Man ticket tracking rows per member/year. Requires the tickets:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      ticketStatus: z.enum(TICKET_STATUSES).optional().openapi({ description: "Filter by ticket status" }),
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: TicketListResponseSchema } }, description: "List of ticket rows" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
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
  description:
    "Admin projection for ticket tracking pages. Requires tickets:read, vehicle-passes:read, members:read, and an admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: AdminTicketListResponseSchema } },
      description: "Admin ticket rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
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
  description: "Admin-only. Creates the camp-year row if missing; omitted fields stay unchanged.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid(), year: z.coerce.number().int().min(2000).max(2100) }),
    body: { content: { "application/json": { schema: UpdateTicketBodySchema } }, required: true },
  },
  responses: updateTicketRoute.responses,
});

export const ticketsRouter = new OpenAPIHono();

ticketsRouter.use("*", ...withApiKeyAndMember());

function serializeTicket(row: NonNullable<Awaited<ReturnType<typeof getTicketById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    year: row.year,
    ticketStatus: row.ticketStatus,
    ticketConfirmationNumber: row.ticketConfirmationNumber,
    ticketNotes: row.ticketNotes,
    hasWillCallTicket: row.hasWillCallTicket,
  };
}

ticketsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:read");
  const { year, ticketStatus, userId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listTickets(orgId, {
    year,
    ticketStatus,
    userId: scopeToMember(c, userId),
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeTicket), nextCursor: page.nextCursor }, 200);
});

ticketsRouter.openapi(adminListRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:read");
  requireApiScope(c, "vehicle-passes:read");
  requireApiScope(c, "members:read");
  requireAdminMember(c);
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listAdminTicketRows(orgId, { year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        userId: row.userId,
        year: row.year,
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
});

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
  const fields: Record<string, unknown> = {};
  if (body.ticketStatus !== undefined) fields.ticketStatus = body.ticketStatus;
  if (body.ticketConfirmationNumber !== undefined) fields.ticketConfirmationNumber = body.ticketConfirmationNumber;
  if (Object.keys(fields).length === 0) throw new ValidationError("No ticket fields to update");
  await upsertCampYear(row.userId, row.year, orgId, fields);
  const updated = await getTicketById(id, orgId);
  if (!updated) throw new NotFoundError("Ticket", id);
  return c.json(serializeTicket(updated), 200);
});

ticketsRouter.openapi(upsertTicketRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:write");
  requireAdminMember(c);
  const { memberId, year } = c.req.valid("param");
  try {
    const row = await upsertMemberTicketFields(memberId, year, orgId, c.req.valid("json"));
    return c.json(serializeTicket(row), 200);
  } catch (error) {
    if (error instanceof InvalidMemberError) throw new NotFoundError("Member", memberId);
    throw error;
  }
});
