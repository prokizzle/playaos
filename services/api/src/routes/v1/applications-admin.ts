import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getApplicationById, getProfileById, listApplications } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { addNote, getAnnotations, setScore, setTags } from "@playa-os/portal-data/applications/annotations";
import { getApplicationCapacityForOrg } from "@playa-os/portal-data/applications/capacity";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts/application-status";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { presentApplicationAdmin } from "./application-presenter";
import { ApplicationAdminSchema, ApplicationCapacitySchema } from "./applications-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationsAdminError");

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  429: rateLimit429(ErrorSchema),
};

function throwResultError(code: string, error: string): never {
  if (code === "validation") throw new ValidationError(error);
  if (code === "not_found") throw new NotFoundError("Application");
  if (code === "capacity") throw new ConflictError(error);
  throw new ApiError(error, "UNKNOWN", code === "internal" ? 500 : 400);
}

async function actorDisplayName(orgId: string, profileId: string, email: string | null): Promise<string> {
  const profile = await getProfileById(profileId, orgId);
  return profile?.name ?? email ?? "Admin";
}

const TransitionBody = z
  .object({
    to: z.enum(APPLICATION_STATUSES),
    rejectionReason: z.string().optional(),
    notify: z.boolean().optional(),
  })
  .openapi("ApplicationTransitionBody");

const transitionRoute = createRoute({
  method: "patch",
  path: "/applications/{id}",
  tags: ["Applications"],
  summary: "Transition an application status",
  description: "Admin-only. Requires applications:write and a member token (ADR-087 / PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { "application/json": { schema: TransitionBody } }, required: true },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ applicationId: z.string().uuid(), status: z.string() }),
        },
      },
      description: "Transitioned",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Conflict" },
    ...authResponses,
  },
});

const ApplicationsAdminListResponseSchema = paginatedResponse(ApplicationAdminSchema, "ApplicationsAdminListResponse");

const listAdminRoute = createRoute({
  method: "get",
  path: "/admin/applications",
  tags: ["Applications"],
  summary: "List applications (admin)",
  description:
    "Admin-only (PLA-1322). The member-safe application shape plus the applicant phone, referrer name and admin-managed metadata. Requires applications:read and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: "Filter by status" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year (e.g. 2025)" }),
      virginBurner: z
        .enum(["true", "false"])
        .optional()
        .openapi({ description: "Filter to first-time / returning burners" }),
      hasReferral: z
        .enum(["true", "false"])
        .optional()
        .openapi({ description: "Filter to applications with / without a referrer" }),
      q: z.string().optional().openapi({ description: "Case-insensitive search on the applicant's name or email" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: ApplicationsAdminListResponseSchema } },
      description: "List of applications",
    },
    ...authResponses,
  },
});

const capacityRoute = createRoute({
  method: "get",
  path: "/admin/applications/capacity",
  tags: ["Applications"],
  summary: "Application capacity for a camp year",
  description:
    "Admin-only (PLA-1328). The approved-application count against the camp cap for the given year, defaulting to the org's active camp year. Requires applications:read and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce
        .number()
        .int()
        .optional()
        .openapi({ description: "Camp year (defaults to the org's active camp year)" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: ApplicationCapacitySchema } }, description: "Capacity" },
    ...authResponses,
  },
});

const getDetailRoute = createRoute({
  method: "get",
  path: "/admin/applications/{id}",
  tags: ["Applications"],
  summary: "Admin-scoped application detail",
  description:
    "Admin-only (PLA-1269). The member-safe application shape plus admin-managed metadata — tags, referredByUserId, assignedInterviewerId, reviewedAt. Requires applications:read and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: ApplicationAdminSchema } }, description: "Application" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const annotationsRoute = createRoute({
  method: "get",
  path: "/applications/{id}/annotations",
  tags: ["Applications"],
  summary: "Get application annotations",
  description: "Admin-only. Requires applications:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Annotations" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const noteRoute = createRoute({
  method: "post",
  path: "/applications/{id}/notes",
  tags: ["Applications"],
  summary: "Add an application note",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: z.object({ body: z.string().min(1) }).openapi("ApplicationNoteBody") } },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.unknown() } }, description: "Created" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const tagsRoute = createRoute({
  method: "put",
  path: "/applications/{id}/tags",
  tags: ["Applications"],
  summary: "Set application tags",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": { schema: z.object({ tags: z.array(z.string()) }).openapi("ApplicationTagsBody") },
      },
      required: true,
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Updated" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const scoreRoute = createRoute({
  method: "put",
  path: "/applications/{id}/scores",
  tags: ["Applications"],
  summary: "Set application score",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ value: z.number().int().min(1).max(5) }).openapi("ApplicationScoreBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Updated" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

/**
 * Admin application writes promoted from embed/admin (PLA-1203 / ADR-087).
 * Mounted alongside the read-only applicationsRouter; both use withApiKeyAndMember.
 */
export const applicationsAdminRouter = new OpenAPIHono();

applicationsAdminRouter.use("*", ...withApiKeyAndMember());

applicationsAdminRouter.openapi(transitionRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const result = await transitionApplicationForOrg({
    db: dbAdmin,
    orgId,
    applicationId: id,
    to: body.to,
    actorProfileId: actor.profileId,
    rejectionReason: body.rejectionReason,
    notify: body.notify,
  });
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json({ applicationId: result.value.applicationId, status: result.value.status }, 200);
});

applicationsAdminRouter.openapi(listAdminRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const { status, year, virginBurner, hasReferral, q, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const apps = await listApplications(orgId, {
    status,
    year,
    search: q,
    virginBurner: virginBurner === undefined ? undefined : virginBurner === "true",
    hasReferral: hasReferral === undefined ? undefined : hasReferral === "true",
    limit: limit + 1,
    offset,
  });
  const page = paginate(apps, limit, offset);
  return c.json({ data: page.data.map(presentApplicationAdmin), nextCursor: page.nextCursor }, 200);
});

// Registered before the `{id}` detail route so `capacity` is not read as an id.
applicationsAdminRouter.openapi(capacityRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const { year } = c.req.valid("query");
  const resolvedYear = year ?? (await getActiveCampYear(orgId));
  return c.json(await getApplicationCapacityForOrg(orgId, dbAdmin, resolvedYear), 200);
});

applicationsAdminRouter.openapi(getDetailRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const app = await getApplicationById(c.req.valid("param").id, orgId);
  if (!app) throw new NotFoundError("Application");
  return c.json(presentApplicationAdmin(app), 200);
});

applicationsAdminRouter.openapi(annotationsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const result = await getAnnotations({ db: dbAdmin, orgId, applicationId: c.req.valid("param").id });
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 200);
});

applicationsAdminRouter.openapi(noteRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { body } = c.req.valid("json");
  const result = await addNote({
    db: dbAdmin,
    orgId,
    applicationId: id,
    authorId: actor.profileId,
    authorName: await actorDisplayName(orgId, actor.profileId, actor.email),
    body,
  });
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 201);
});

applicationsAdminRouter.openapi(tagsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { tags } = c.req.valid("json");
  const result = await setTags({ db: dbAdmin, orgId, applicationId: id, tags });
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 200);
});

applicationsAdminRouter.openapi(scoreRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { value } = c.req.valid("json");
  const result = await setScore({
    db: dbAdmin,
    orgId,
    applicationId: id,
    adminId: actor.profileId,
    adminName: await actorDisplayName(orgId, actor.profileId, actor.email),
    value,
  });
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 200);
});
