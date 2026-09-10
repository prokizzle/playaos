import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getScholarshipById, listScholarships } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const SCHOLARSHIP_STATUSES = ["assigned", "used", "expired"] as const;

const ScholarshipSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    year: z.number().int(),
    promoCode: z.string(),
    discountAmount: z.string(),
    reason: z.string().nullable(),
    status: z.enum(SCHOLARSHIP_STATUSES),
    usedAt: z.string().nullable(),
    discountCodeId: z.string().nullable(),
  })
  .openapi("Scholarship");

const ScholarshipListResponseSchema = paginatedResponse(ScholarshipSchema, "ScholarshipListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ScholarshipError");

const scholarshipIdParam = z.object({ id: z.string().uuid().openapi({ description: "Scholarship ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/scholarships",
  tags: ["Scholarships"],
  summary: "List scholarships",
  description:
    "Returns assigned/used/expired scholarships. Requires the scholarships:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      status: z.enum(SCHOLARSHIP_STATUSES).optional().openapi({ description: "Filter by status" }),
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: ScholarshipListResponseSchema } },
      description: "List of scholarships",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/scholarships/{id}",
  tags: ["Scholarships"],
  summary: "Get a scholarship",
  description: "Requires the scholarships:read scope.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: scholarshipIdParam },
  responses: {
    200: { content: { "application/json": { schema: ScholarshipSchema } }, description: "Scholarship" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Scholarship not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const scholarshipsRouter = new OpenAPIHono();

scholarshipsRouter.use("*", ...withApiKeyAndMember());

function serializeScholarship(row: NonNullable<Awaited<ReturnType<typeof getScholarshipById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    year: row.year,
    promoCode: row.promoCode,
    discountAmount: row.discountAmount,
    reason: row.reason,
    status: row.status,
    usedAt: row.usedAt,
    discountCodeId: row.discountCodeId,
  };
}

scholarshipsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:read");
  const { year, status, userId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listScholarships(orgId, {
    year,
    status,
    userId: scopeToMember(c, userId),
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeScholarship), nextCursor: page.nextCursor }, 200);
});

scholarshipsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const scholarship = await getScholarshipById(id, orgId);
  if (!scholarship || !canAccessMemberRow(member, scholarship.userId)) throw new NotFoundError("Scholarship", id);
  return c.json(serializeScholarship(scholarship), 200);
});
