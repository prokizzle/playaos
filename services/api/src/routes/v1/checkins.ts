import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { checkInMember, checkOutMember, getCheckinById, getProfileById, listCheckins } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, resolveMemberTarget, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/** Values permitted by the DB `checkin_log_type_check` constraint. */
const CHECKIN_TYPES = ["placement", "donation", "lnt", "general"] as const;

const CheckinSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    checkedInAt: z.string(),
    checkedOutAt: z.string().nullable(),
    type: z.enum(CHECKIN_TYPES).nullable(),
    notes: z.string().nullable(),
  })
  .openapi("Checkin");

const CheckinListResponseSchema = paginatedResponse(CheckinSchema, "CheckinListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("CheckinError");

const CreateCheckinSchema = z
  .object({
    memberId: z.string().uuid().optional().openapi({
      description: "Member profile ID (uuid) to check in (defaults to the acting member; required for admin callers)",
    }),
    type: z.enum(CHECKIN_TYPES).optional().openapi({ description: "Check-in type" }),
    notes: z.string().optional().openapi({ description: "Free-text notes" }),
  })
  .openapi("CreateCheckin");

const checkinIdParam = z.object({ id: z.string().uuid().openapi({ description: "Check-in ID (uuid)" }) });

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
  409: { content: { "application/json": { schema: ErrorSchema } }, description: "Conflict" },
  429: rateLimit429(ErrorSchema),
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/checkins",
  tags: ["Checkins"],
  summary: "List check-in log entries",
  description:
    "Returns check-in/out status. Requires the checkins:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      memberId: z.string().uuid().optional().openapi({ description: "Filter by member profile ID" }),
      activeOnly: z
        .enum(["true", "false"])
        .optional()
        .openapi({ description: "Only return members currently checked in" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: CheckinListResponseSchema } }, description: "List of check-ins" },
    401: errorResponses[401],
    403: errorResponses[403],
    429: rateLimit429(ErrorSchema),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/checkins",
  tags: ["Checkins"],
  summary: "Check a member in",
  description: "Requires the checkins:write scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: { content: { "application/json": { schema: CreateCheckinSchema } }, required: true },
  },
  responses: {
    201: { content: { "application/json": { schema: CheckinSchema } }, description: "Created check-in" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin caller omitted memberId" },
    ...errorResponses,
  },
});

const checkoutRouteDef = createRoute({
  method: "post",
  path: "/checkins/{id}/checkout",
  tags: ["Checkins"],
  summary: "Check a member out",
  description: "Requires the checkins:write scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: checkinIdParam },
  responses: {
    200: { content: { "application/json": { schema: CheckinSchema } }, description: "Checked-out entry" },
    ...errorResponses,
  },
});

export const checkinsRouter = new OpenAPIHono();

checkinsRouter.use("*", ...withApiKeyAndMember());

function serializeCheckin(row: {
  id: string;
  orgId: string;
  userId: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  type: string | null;
  notes: string | null;
}) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    checkedInAt: row.checkedInAt,
    checkedOutAt: row.checkedOutAt,
    // DB-constrained to CHECKIN_TYPES (checkin_log_type_check); the column is
    // stored as text() since drizzle-kit doesn't model the CHECK as an enum.
    type: row.type as (typeof CHECKIN_TYPES)[number] | null,
    notes: row.notes,
  };
}

checkinsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "checkins:read");
  const { memberId, activeOnly, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own log rows.
  const rows = await listCheckins(orgId, {
    userId: scopeToMember(c, memberId),
    activeOnly: activeOnly === "true",
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeCheckin), nextCursor: page.nextCursor }, 200);
});

checkinsRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "checkins:write");
  const { type, notes } = c.req.valid("json");
  // Member-scoped (PLA-1195): a member may only check themselves in.
  const memberId = resolveMemberTarget(c, c.req.valid("json").memberId);
  // Validate the member profile belongs to this org before writing a log row
  // that FK-references it — a cross-org memberId would otherwise leak (PLA-764).
  const member = await getProfileById(memberId, orgId);
  if (!member) throw new NotFoundError("Member", memberId);
  const row = await checkInMember({ orgId, userId: memberId, type, notes });
  return c.json(serializeCheckin(row), 201);
});

checkinsRouter.openapi(checkoutRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "checkins:write");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  // Member-scoped (PLA-1195): a member may only check out their own log row.
  const existing = await getCheckinById(id, orgId);
  if (!existing || !canAccessMemberRow(member, existing.userId)) throw new NotFoundError("Active check-in", id);
  const row = await checkOutMember(id, orgId);
  if (!row) throw new NotFoundError("Active check-in", id);
  return c.json(serializeCheckin(row), 200);
});
