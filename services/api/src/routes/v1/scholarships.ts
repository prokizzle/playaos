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
import {
  EventRequiredErrorSchema,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveCallerOptionalListScope,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, isActiveAdminMember, requireMember, scopeToMember } from "../../middleware/member-auth";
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
    ...eventScopeBody,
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
    "Admin-only. Creates the discount code and scholarship and syncs the code to Givebutter: an event code to the campaign mapped to that event's Base Dues tier, an annual code to the campaign mapped to that year's annual Base Dues tier, never another scope's. With no mapping for its scope the code stays local-only. Requires scholarships:write and a member token (PLA-1266). Scope with `eventId` or `year` (ADR-132): a year with one event creates an event scholarship (`event_id` set, no year), a year with none creates an annual one, and with neither the org's configured active camp year is used (400 when none is configured). An unknown or foreign event is 404, a year that disagrees with `eventId` is 400, and a year matching several events is 409 EVENT_REQUIRED. An event scholarship needs a member who takes part in the event (else 409 CONFLICT). Provider-managed (Givebutter) scholarships follow the same rule: on an event their code maps to the event's Base Dues tier, the event must be published, and the member must take part in it (else 409 CONFLICT); an undated event with no camp-year mapping also needs `year`.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateScholarshipBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: ScholarshipSchema } }, description: "Created scholarship" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: {
      content: { "application/json": { schema: z.union([EventRequiredErrorSchema, ErrorSchema]) } },
      description:
        "EVENT_REQUIRED when the year matches several events; CONFLICT when the promo code already exists or the event cannot take a scholarship",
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
    "Admin-only. Moves a scholarship between assigned/used/expired, syncing its discount code. Requires scholarships:write and a member token (PLA-1266). An archived event's scholarship cannot move to assigned or expired (403 EVENT_READ_ONLY, ADR-132); marking it used stays allowed, since it records a payment that already succeeded.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: scholarshipIdParam,
    body: { content: { "application/json": { schema: UpdateScholarshipBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: ScholarshipSchema } }, description: "Updated scholarship" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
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
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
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
    "Returns assigned/used/expired scholarships. Requires the scholarships:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none. With neither `eventId` nor `year` the list is organization-wide. Otherwise the scope resolves under ADR-132: a year with one event lists that event's rows, a year with none lists the annual rows, an unknown or foreign event is 404, a year that disagrees with `eventId` is 400, and a year matching several events is 409 EVENT_REQUIRED. Draft events are admin-only (ADR-128): for anyone but an active admin, a draft `eventId` is 404 like an unknown one, even with a `year` that disagrees, and the list leaves rows of draft events out.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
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
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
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

/**
 * Scope for a create (ADR-132). With neither param, the configured active camp year (never the
 * clock). This non-provider event path stores no year, so an undated event can take a scholarship by
 * `eventId` alone. Only the provider-managed path (`resolveYearedEventScope`) needs `year` for an
 * undated event with no camp-year mapping, because its Givebutter code maps to a year's Base Dues tier.
 */
async function createScope(orgId: string, params: { year?: number; eventId?: string }) {
  const year = params.year ?? (params.eventId ? undefined : await requireConfiguredCampYear(orgId));
  return resolveRequestEventScope(orgId, { year, eventId: params.eventId });
}

scholarshipsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "scholarships:read");
    const { year, eventId, status, userId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Member-scoped (PLA-1195): non-admins are pinned to their own rows. Authorize the member
    // before resolving the scope, so a request without a member token gets 401, not a 409 listing events.
    const memberUserId = scopeToMember(c, userId);
    const seesDrafts = isActiveAdminMember(requireMember(c));
    const rows = await listScholarships(orgId, {
      ...(await resolveCallerOptionalListScope(orgId, { year, eventId }, seesDrafts)),
      // With no scope the list spans every year: the query leaves draft rows out, before paging.
      hideDraftEvents: !seesDrafts,
      status,
      userId: memberUserId,
      limit: limit + 1,
      offset,
    });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeScholarship), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

scholarshipsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "scholarships:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  // A draft event's row is admin-only (ADR-128): for anyone else it is the unknown id's 404.
  const scholarship = await getScholarshipById(id, orgId, { hideDraftEvents: !isActiveAdminMember(member) });
  if (!scholarship || !canAccessMemberRow(member, scholarship.userId)) throw new NotFoundError("Scholarship", id);
  return c.json(serializeScholarship(scholarship), 200);
});

scholarshipsRouter.openapi(
  createScholarshipRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "scholarships:write");
    await paymentOperation(() => requireFinanceProfile(orgId, requireMember(c).profileId));
    const { year, eventId, providerManaged, ...data } = c.req.valid("json");
    if (providerManaged) {
      // The Givebutter code needs a year for its Base Dues tier, so resolve a yeared scope.
      const provider = await resolveYearedEventScope(orgId, { year, eventId });
      const providerScope =
        provider.kind === "event" ? { year: provider.year, eventId: provider.event.id } : { year: provider.year };
      const created = await paymentOperation(() => createProviderScholarship(orgId, providerScope, data));
      return c.json(serializeScholarship(created), 201);
    }
    const scope = await createScope(orgId, { year, eventId });
    const result = await createScholarship({
      db: dbAdmin,
      orgId,
      scope: scope.kind === "event" ? { kind: "event", eventId: scope.event.id } : { kind: "annual", year: scope.year },
      data,
    });
    if (!result.ok) throwScholarshipWriteError(result.code, result.error);
    const row = await getScholarshipById(result.value.id, orgId);
    if (!row) throw new NotFoundError("Scholarship", result.value.id);
    return c.json(serializeScholarship(row), 201);
  },
  rejectInvalidScopeParams,
);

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
