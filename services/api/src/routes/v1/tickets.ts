import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getTicketById, listTickets } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;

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

ticketsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "tickets:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const ticket = await getTicketById(id, orgId);
  if (!ticket || !canAccessMemberRow(member, ticket.userId)) throw new NotFoundError("Ticket", id);
  return c.json(serializeTicket(ticket), 200);
});
