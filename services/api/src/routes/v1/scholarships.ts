import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getScholarshipById, listScholarships } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { requireFinanceProfile } from "@playa-os/portal-data/payments/admin";
import { readScholarshipProviderState } from "@playa-os/portal-data/scholarships/admin-read";
import {
  createProviderScholarship,
  deleteProviderScholarship,
  updateProviderScholarshipStatus,
} from "@playa-os/portal-data/scholarships/provider-write";
import {
  createScholarship,
  deleteScholarship,
  updateScholarshipStatus,
} from "@playa-os/portal-data/scholarships/write";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { paymentOperation } from "./payments-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const SCHOLARSHIP_STATUSES = ["assigned", "used", "expired"] as const;

const ScholarshipSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    eventId: z.string().nullable(),
    year: z.number().int().nullable(),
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

const CreateScholarshipBodySchema = z
  .object({
    userId: z.string().uuid(),
    promoCode: z.string().trim().min(1),
    providerManaged: z.boolean().optional(),
    discountAmount: z.number().positive(),
    reason: z.string().optional(),
    year: z.number().int().optional(),
    eventId: z.string().uuid().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.eventId && value.year !== undefined) {
      ctx.addIssue({ code: "custom", message: "Choose an event or a legacy year, not both", path: ["eventId"] });
    }
    if (value.eventId && value.providerManaged) {
      ctx.addIssue({
        code: "custom",
        message: "Event-scoped scholarships must use an event-eligible discount code",
        path: ["providerManaged"],
      });
    }
  })
  .openapi("CreateScholarshipBody");

const UpdateScholarshipBodySchema = z
  .object({
    status: z.enum(SCHOLARSHIP_STATUSES),
    verifyProvider: z.boolean().optional(),
    providerManaged: z.boolean().optional(),
  })
  .openapi("UpdateScholarshipBody");

function throwScholarshipWriteError(code: string, error: string): never {
  if (code === "not_found") throw new NotFoundError("Scholarship");
  if (code === "conflict") throw new ConflictError(error);
  if (code === "validation") throw new ValidationError(error);
  if (code === "forbidden") throw new ForbiddenError(error);
  if (code === "upstream") throw new ApiError(error, "UNKNOWN", 502);
  throw new ApiError(error, "UNKNOWN", 500);
}

const createScholarshipRoute = createRoute({
  method: "post",
  path: "/scholarships",
  tags: ["Scholarships"],
  summary: "Create a scholarship",
  description:
    "Admin-only. Creates the discount code and scholarship; annual codes sync to Givebutter, event codes stay event-eligible locally. Requires scholarships:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateScholarshipBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: ScholarshipSchema } }, description: "Created scholarship" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "No active camp year, or promo code already exists",
    },
    502: { content: { "application/json": { schema: ErrorSchema } }, description: "Givebutter sync failed" },
    429: rateLimit429(ErrorSchema),
  },
});

const updateScholarshipRoute = createRoute({
  method: "patch",
  path: "/scholarships/{id}",
  tags: ["Scholarships"],
  summary: "Update a scholarship status",
  description:
    "Admin-only. Moves a scholarship between assigned/used/expired, syncing its discount code. Requires scholarships:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: scholarshipIdParam,
    body: { content: { "application/json": { schema: UpdateScholarshipBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: ScholarshipSchema } }, description: "Updated scholarship" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Scholarship not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid status transition" },
    429: rateLimit429(ErrorSchema),
  },
});

const deleteScholarshipRoute = createRoute({
  method: "delete",
  path: "/scholarships/{id}",
  tags: ["Scholarships"],
  summary: "Delete a scholarship",
  description:
    "Admin-only. Deactivates the discount code, then deletes the scholarship. Requires scholarships:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: scholarshipIdParam, query: z.object({ providerManaged: z.enum(["true", "false"]).optional() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.boolean() }) } },
      description: "Deleted",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Scholarship not found" },
    429: rateLimit429(ErrorSchema),
  },
});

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
      eventId: z.string().uuid().optional().openapi({ description: "Filter by event" }),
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
    eventId: row.eventId,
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
  const { year, eventId, status, userId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listScholarships(orgId, {
    year,
    eventId,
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

scholarshipsRouter.openapi(createScholarshipRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:write");
  await paymentOperation(() => requireFinanceProfile(orgId, requireMember(c).profileId));
  const body = c.req.valid("json");
  if (body.providerManaged)
    return c.json(serializeScholarship(await paymentOperation(() => createProviderScholarship(orgId, body))), 201);
  const result = await createScholarship({ db: dbAdmin, orgId, data: body });
  if (!result.ok) throwScholarshipWriteError(result.code, result.error);
  const row = await getScholarshipById(result.value.id, orgId);
  if (!row) throw new NotFoundError("Scholarship", result.value.id);
  return c.json(serializeScholarship(row), 201);
});

scholarshipsRouter.openapi(updateScholarshipRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:write");
  await paymentOperation(() => requireFinanceProfile(orgId, requireMember(c).profileId));
  const { id } = c.req.valid("param");
  const { status, verifyProvider, providerManaged } = c.req.valid("json");
  if (providerManaged)
    return c.json(
      serializeScholarship(await paymentOperation(() => updateProviderScholarshipStatus(orgId, id, status))),
      200,
    );
  if (status === "used" && verifyProvider) {
    const state = await paymentOperation(() => readScholarshipProviderState(orgId, id));
    if (state.givebutterUsed < 1) throw new ConflictError("Givebutter has not recorded this code as redeemed");
  }
  const result = await updateScholarshipStatus({ db: dbAdmin, orgId, scholarshipId: id, status });
  if (!result.ok) throwScholarshipWriteError(result.code, result.error);
  const row = await getScholarshipById(id, orgId);
  if (!row) throw new NotFoundError("Scholarship", id);
  return c.json(serializeScholarship(row), 200);
});

scholarshipsRouter.openapi(deleteScholarshipRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:write");
  await paymentOperation(() => requireFinanceProfile(orgId, requireMember(c).profileId));
  const { id } = c.req.valid("param");
  if (c.req.valid("query").providerManaged === "true")
    return c.json(await paymentOperation(() => deleteProviderScholarship(orgId, id)), 200);
  const result = await deleteScholarship({ db: dbAdmin, orgId, scholarshipId: id });
  if (!result.ok) throwScholarshipWriteError(result.code, result.error);
  return c.json({ id, deleted: true as const }, 200);
});
