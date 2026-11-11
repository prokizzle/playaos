import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getApplicationById, getProfileById, listApplications } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { addNote, getAnnotations, setScore, setTags } from "@playa-os/portal-data/applications/annotations";
import { getApplicationCapacityForOrg } from "@playa-os/portal-data/applications/capacity";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { ApplicationWorkflowError, runApplicationWorkflow } from "@playa-os/portal-data/applications/workflow";
import { getApplicationWorkflowOptions } from "@playa-os/portal-data/applications/workflow-options";
import { ContractError } from "@playa-os/portal-data/contracts";
import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts/application-status";

import { withWritableApplicationEvent } from "../../lib/application-event-writable";
import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import {
  ApiError,
  ConflictError,
  EventFullError,
  EventReadOnlyError,
  NotFoundError,
  ValidationError,
} from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveOptionalListScope,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { getApiKey, requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { presentApplicationAdmin } from "./application-presenter";
import { ApplicationAdminSchema, ApplicationCapacitySchema } from "./applications-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationsAdminError");

const scopeResponses = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
  409: eventRequired409,
};

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  429: rateLimit429(ErrorSchema),
};

function throwResultError(code: string, error: string): never {
  if (code === "validation") throw new ValidationError(error);
  // The application's event is archived (ADR-128/132): 403 EVENT_READ_ONLY with the domain message.
  if (code === "event_read_only") throw new EventReadOnlyError(error);
  if (code === "not_found") throw new NotFoundError("Application");
  // An approval into a full event (playa-0i3qp.11.59): 409 EVENT_FULL, not a retryable CONFLICT.
  if (code === "event_full") throw new EventFullError(error);
  if (code === "capacity" || code === "conflict") throw new ConflictError(error);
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
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Conflict, or EVENT_FULL when an approval would take a seat the event does not have",
    },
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
    "Admin-only (PLA-1322). The member-safe application shape plus the applicant phone, referrer name and admin-managed metadata. Requires applications:read and a member token. Scoped with `eventId` or `year` (ADR-132): an event's applications, or a year's when it has no event. With neither, every year. An unknown event is 404; a year matching several events is 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: "Filter by status" }),
      ...eventScopeQuery,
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
    ...scopeResponses,
    ...authResponses,
  },
});

const capacityRoute = createRoute({
  method: "get",
  path: "/admin/applications/capacity",
  tags: ["Applications"],
  summary: "Application capacity for an event or camp year",
  description:
    "Admin-only (PLA-1328). The approved-application count against the camp cap, scoped with `eventId` or `year` (ADR-132): an event's applications, or a year's when it has no event. With neither, the org's configured active camp year; 400 when none is configured. An unknown event is 404; a year matching several events is 409 EVENT_REQUIRED. Requires applications:read and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object(eventScopeQuery),
  },
  responses: {
    200: { content: { "application/json": { schema: ApplicationCapacitySchema } }, description: "Capacity" },
    ...scopeResponses,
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

applicationsAdminRouter.openapi(
  listAdminRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    requireAdminMember(c);
    const { status, year, eventId, virginBurner, hasReferral, q, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    const scope = await resolveOptionalListScope(orgId, { year, eventId });
    const apps = await listApplications(orgId, {
      status,
      ...scope,
      search: q,
      virginBurner: virginBurner === undefined ? undefined : virginBurner === "true",
      hasReferral: hasReferral === undefined ? undefined : hasReferral === "true",
      limit: limit + 1,
      offset,
    });
    const page = paginate(apps, limit, offset);
    return c.json(
      {
        data: page.data.map((app) => presentApplicationAdmin(app, getApiKey(c).scopes.includes("applications:write"))),
        nextCursor: page.nextCursor,
      },
      200,
    );
  },
  rejectInvalidScopeParams,
);

// Registered before the `{id}` detail route so `capacity` is not read as an id.
applicationsAdminRouter.openapi(
  capacityRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    requireAdminMember(c);
    const params = c.req.valid("query");
    // Neither param: the configured active camp year. An event needs no year here, so an undated
    // event still reports its capacity.
    const scope = await resolveRequestEventScope(
      orgId,
      params.year === undefined && !params.eventId ? { year: await requireConfiguredCampYear(orgId) } : params,
    );
    const capacityScope = scope.kind === "event" ? { eventId: scope.event.id } : { year: scope.year };
    return c.json(await getApplicationCapacityForOrg(orgId, dbAdmin, capacityScope), 200);
  },
  rejectInvalidScopeParams,
);

const workflowOptionsRoute = createRoute({
  method: "get",
  path: "/admin/applications/workflow-options",
  tags: ["Applications"],
  summary: "List application admin selectors",
  description:
    "Admin users, interviewer workload and matching referrers. Workload is scoped with `eventId` or `year` (ADR-132); with neither, the configured camp year. A year matching several events is 409 EVENT_REQUIRED; retry with `eventId`.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      q: z.string().max(200).optional(),
      excludeUserId: z.string().uuid().optional(),
      ...eventScopeQuery,
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z
            .object({
              admins: z.array(z.object({ id: z.string(), name: z.string().nullable() })),
              workload: z.array(
                z.object({
                  interviewerId: z.string(),
                  interviewerName: z.string().nullable(),
                  pendingInterviews: z.number(),
                  completedInterviews: z.number(),
                  totalAssigned: z.number(),
                  lastAssignedAt: z.string().nullable(),
                }),
              ),
              referrers: z.array(z.object({ id: z.string(), displayName: z.string() })),
            })
            .openapi("ApplicationWorkflowOptions"),
        },
      },
      description: "Admin users, workload and matching referrers",
    },
    ...scopeResponses,
    ...authResponses,
  },
});
applicationsAdminRouter.openapi(
  workflowOptionsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    requireApiScope(c, "members:read");
    requireAdminMember(c);
    // Workload counts the requested event or year; with neither, the configured camp year (400 when
    // none is configured, as for the other unscoped admin reads, playa-0i3qp.11.5.8). A year resolves
    // like any year-only request: its event when it has one, else its annual rows. A year with several
    // events is 409 EVENT_REQUIRED, which a retry with `eventId` answers.
    const { year, eventId, ...input } = c.req.valid("query");
    const resolved = await resolveYearedEventScope(orgId, { year, eventId });
    const scope =
      resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
    return c.json(await getApplicationWorkflowOptions(orgId, scope, input), 200);
  },
  rejectInvalidScopeParams,
);

applicationsAdminRouter.openapi(getDetailRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const app = await getApplicationById(c.req.valid("param").id, orgId);
  if (!app) throw new NotFoundError("Application");
  return c.json(presentApplicationAdmin(app, getApiKey(c).scopes.includes("applications:write")), 200);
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
  const authorName = await actorDisplayName(orgId, actor.profileId, actor.email);
  const result = await withWritableApplicationEvent(orgId, id, (tx) =>
    addNote({ db: tx, orgId, applicationId: id, authorId: actor.profileId, authorName, body }),
  );
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 201);
});

applicationsAdminRouter.openapi(tagsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { tags } = c.req.valid("json");
  const result = await withWritableApplicationEvent(orgId, id, (tx) =>
    setTags({ db: tx, orgId, applicationId: id, tags }),
  );
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 200);
});

applicationsAdminRouter.openapi(scoreRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { value } = c.req.valid("json");
  const adminName = await actorDisplayName(orgId, actor.profileId, actor.email);
  const result = await withWritableApplicationEvent(orgId, id, (tx) =>
    setScore({ db: tx, orgId, applicationId: id, adminId: actor.profileId, adminName, value }),
  );
  if (!result.ok) throwResultError(result.code, result.error);
  return c.json(result.value, 200);
});

const workflowRoute = createRoute({
  method: "post",
  path: "/admin/applications/{id}/workflow",
  tags: ["Applications"],
  summary: "Perform an admin application workflow",
  description:
    "Requires applications:write and an active admin member. Validates camp ownership and records the acting admin.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .discriminatedUnion("action", [
              z.object({ action: z.literal("invite") }),
              z.object({ action: z.literal("assign_interviewer"), interviewerId: z.string().uuid().nullable() }),
              z.object({ action: z.literal("schedule_manual"), scheduledAt: z.string().datetime({ offset: true }) }),
              z.object({ action: z.literal("red_flag"), flag: z.string().trim().min(1).max(10000) }),
              z.object({ action: z.literal("interview_note"), note: z.string().trim().min(1).max(10000) }),
              z.object({ action: z.literal("referrer"), referrerUserId: z.string().uuid().nullable() }),
              z.object({
                action: z.literal("transition"),
                to: z.enum(["approved", "rejected", "waitlisted", "interviewed"]),
                reason: z.string().max(10000).optional(),
                activateMemberOnApproval: z.boolean().optional(),
              }),
            ])
            .openapi("ApplicationWorkflowInput"),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ applicationId: z.string().uuid() }) } },
      description: "Workflow completed",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid workflow" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Capacity exceeded" },
    ...authResponses,
  },
});

applicationsAdminRouter.openapi(workflowRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  try {
    const result = await runApplicationWorkflow({
      orgId,
      applicationId: c.req.valid("param").id,
      actorProfileId: actor.profileId,
      operation: c.req.valid("json"),
    });
    return c.json(result, 200);
  } catch (error) {
    if (error instanceof ContractError) throw new ValidationError(error.message);
    if (error instanceof ApplicationWorkflowError) throwResultError(error.code, error.message);
    throw error;
  }
});
