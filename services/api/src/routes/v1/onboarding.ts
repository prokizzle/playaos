import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createMemberCustomChecklistItem,
  deleteMemberCustomChecklistItem,
  listChecklistItems,
  listMemberCustomChecklistItems,
  listOnboardingProgress,
  updateMemberCustomChecklistItem,
  upsertOnboardingProgress,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { and, eq } from "drizzle-orm";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ConflictError, isDatabaseConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ChecklistCategorySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    sortOrder: z.number().int().nullable(),
  })
  .openapi("OnboardingChecklistCategory");

const ChecklistItemSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    name: z.string(),
    notes: z.string().nullable(),
    /** must | nice | optional | na (PLA-1340). */
    priority: z.string().nullable(),
    firstTimerOnly: z.boolean().nullable(),
    sortOrder: z.number().int().nullable(),
    category: ChecklistCategorySchema.nullable(),
  })
  .openapi("OnboardingChecklistItem");

const MemberCustomChecklistItemSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    categoryId: z.string(),
    name: z.string(),
    completed: z.boolean().nullable(),
    eventId: z.string().uuid().nullable(),
    year: z.number().int().nullable(),
  })
  .openapi("MemberCustomChecklistItem");

const OnboardingProgressSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    itemId: z.string(),
    eventId: z.string().uuid().nullable(),
    year: z.number().int().nullable(),
    completed: z.boolean().nullable(),
  })
  .openapi("OnboardingProgress");

const ChecklistItemListResponseSchema = paginatedResponse(ChecklistItemSchema, "OnboardingChecklistListResponse");
const OnboardingProgressListResponseSchema = paginatedResponse(
  OnboardingProgressSchema,
  "OnboardingProgressListResponse",
);
const MemberCustomChecklistListResponseSchema = paginatedResponse(
  MemberCustomChecklistItemSchema,
  "MemberCustomChecklistItemListResponse",
);

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("OnboardingError");

async function requireEventParticipation(orgId: string, eventId: string, profileId: string) {
  const participation = await dbAdmin.query.eventParticipations.findFirst({
    columns: { id: true },
    where: and(
      eq(eventParticipations.orgId, orgId),
      eq(eventParticipations.eventId, eventId),
      eq(eventParticipations.profileId, profileId),
    ),
  });
  if (!participation) throw new NotFoundError("Event participation");
}

/** The org's configured active camp year. Never the server clock (ADR-128, ADR-132). */
async function requireConfiguredCampYear(orgId: string): Promise<number> {
  const active = await getActiveYear(orgId);
  if (!active) throw new ValidationError("Specify eventId or year: no active camp year is configured");
  return active.year;
}

const checklistRoute = createRoute({
  method: "get",
  path: "/onboarding/checklist",
  tags: ["Onboarding"],
  summary: "List onboarding checklist items",
  description: "Returns the camp's member onboarding checklist. Requires the onboarding:read scope.",
  security: [{ apiKey: [] }],
  request: { query: z.object({ ...paginationQuery }) },
  responses: {
    200: {
      content: { "application/json": { schema: ChecklistItemListResponseSchema } },
      description: "List of checklist items",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const progressRoute = createRoute({
  method: "get",
  path: "/onboarding/progress",
  tags: ["Onboarding"],
  summary: "List member onboarding progress",
  description:
    "Returns per-member checklist completion. Requires the onboarding:read scope. Requires a member token; a non-admin member sees only their own rows, an admin may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      eventId: z.string().uuid().optional().openapi({ description: "Filter by canonical event ID" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: OnboardingProgressListResponseSchema } },
      description: "List of progress rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const customItemsRoute = createRoute({
  method: "get",
  path: "/onboarding/custom-items",
  tags: ["Onboarding"],
  summary: "List the acting member's custom checklist items",
  description:
    "Member-scoped (PLA-1340). Custom checklist items a member added for a camp year. Requires the onboarding:read scope and a member token; non-admins see only their own rows.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member (admins only)" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      eventId: z.string().uuid().optional().openapi({ description: "Filter by canonical event ID" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MemberCustomChecklistListResponseSchema } },
      description: "List of custom checklist items",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const SetProgressBodySchema = z
  .object({
    completed: z.boolean().openapi({ description: "Whether the item is complete" }),
    year: z.number().int().optional().openapi({
      description:
        "Legacy camp year. Without year or eventId the camp's configured active year is used; the request fails with 400 when none is configured.",
    }),
    eventId: z
      .string()
      .uuid()
      .optional()
      .openapi({ description: "Canonical event ID for event participation progress" }),
  })
  .refine((body) => !(body.year !== undefined && body.eventId !== undefined), {
    message: "Specify either a camp year or an event ID, not both",
  })
  .openapi("SetOnboardingProgressBody");

const SetProgressParamsSchema = z.object({
  itemId: z
    .string()
    .uuid()
    .openapi({ param: { name: "itemId", in: "path" } }),
});

const setProgressRoute = createRoute({
  method: "put",
  path: "/onboarding/progress/{itemId}",
  tags: ["Onboarding"],
  summary: "Set member onboarding progress for an item",
  description:
    "Marks a checklist item complete/incomplete for the acting member (upsert on user+item+year). Requires the onboarding:write scope and a member token. The item must belong to the key's org (PLA-1259).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: SetProgressParamsSchema,
    body: { content: { "application/json": { schema: SetProgressBodySchema } }, required: true },
  },
  responses: {
    200: {
      content: { "application/json": { schema: OnboardingProgressSchema } },
      description: "Updated progress row",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Checklist item or event participation not found",
    },
    429: rateLimit429(ErrorSchema),
  },
});

export const onboardingRouter = new OpenAPIHono();

// GET /onboarding/checklist (the camp's item list) stays org-level; /progress is member-scoped.
onboardingRouter.use("*", ...withApiKeyAndMember());

onboardingRouter.openapi(checklistRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:read");
  const { limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listChecklistItems(orgId, { limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        name: row.name,
        notes: row.notes,
        firstTimerOnly: row.firstTimerOnly,
        priority: row.priority,
        sortOrder: row.sortOrder,
        category: row.checklistCategory,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

onboardingRouter.openapi(progressRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:read");
  const { userId, year, eventId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own progress rows.
  const rows = await listOnboardingProgress(orgId, {
    userId: scopeToMember(c, userId),
    year,
    eventId,
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        userId: row.userId,
        itemId: row.itemId,
        eventId: row.eventId,
        year: row.year,
        completed: row.completed,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

onboardingRouter.openapi(customItemsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:read");
  const { userId, year, eventId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listMemberCustomChecklistItems(orgId, {
    userId: scopeToMember(c, userId),
    year,
    eventId,
    limit: limit + 1,
    offset,
  });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        userId: row.userId,
        categoryId: row.categoryId,
        name: row.name,
        completed: row.completed,
        eventId: row.eventId,
        year: row.year,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

onboardingRouter.openapi(setProgressRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:write");
  const member = requireMember(c);
  const { itemId } = c.req.valid("param");
  const { completed, year, eventId } = c.req.valid("json");
  if (eventId) await requireEventParticipation(orgId, eventId, member.profileId);
  const progressInput = {
    orgId,
    userId: member.profileId,
    itemId,
    completed,
    ...(eventId ? { eventId } : { year: year ?? (await requireConfiguredCampYear(orgId)) }),
  };
  const result = await upsertOnboardingProgress(progressInput);
  if (!result.ok) throw new NotFoundError("Checklist item");
  return c.json(
    {
      id: result.value.id,
      orgId: result.value.orgId,
      userId: result.value.userId,
      itemId: result.value.itemId,
      eventId: result.value.eventId,
      year: result.value.year,
      completed: result.value.completed,
    },
    200,
  );
});

const customItemParams = z.object({ id: z.string().uuid() });
const customWriteErrors = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  404: {
    content: { "application/json": { schema: ErrorSchema } },
    description: "Item, category, or event participation not found",
  },
  429: rateLimit429(ErrorSchema),
};

const createCustomItemRoute = createRoute({
  method: "post",
  path: "/onboarding/custom-items",
  tags: ["Onboarding"],
  summary: "Create a personal checklist item for an explicit camp year",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.union([
            z
              .object({
                categoryId: z.string().uuid(),
                name: z.string().trim().min(1).max(500),
                year: z.number().int(),
              })
              .strict(),
            z
              .object({
                categoryId: z.string().uuid(),
                name: z.string().trim().min(1).max(500),
                eventId: z.string().uuid(),
              })
              .strict(),
          ]),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: MemberCustomChecklistItemSchema } }, description: "Created item" },
    ...customWriteErrors,
  },
});

const updateCustomItemRoute = createRoute({
  method: "patch",
  path: "/onboarding/custom-items/{id}",
  tags: ["Onboarding"],
  summary: "Set completion of the acting member's custom checklist item",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: customItemParams,
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ completed: z.boolean() }).strict() } },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: MemberCustomChecklistItemSchema } }, description: "Updated item" },
    ...customWriteErrors,
  },
});

const deleteCustomItemRoute = createRoute({
  method: "delete",
  path: "/onboarding/custom-items/{id}",
  tags: ["Onboarding"],
  summary: "Delete the acting member's custom checklist item",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: customItemParams },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
      description: "Deleted item",
    },
    ...customWriteErrors,
  },
});

function customItemResponse(row: NonNullable<Awaited<ReturnType<typeof createMemberCustomChecklistItem>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    userId: row.userId,
    categoryId: row.categoryId,
    name: row.name,
    completed: row.completed,
    eventId: row.eventId,
    year: row.year,
  };
}

onboardingRouter.openapi(createCustomItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:write");
  const member = requireMember(c);
  const input = c.req.valid("json");
  if ("eventId" in input) await requireEventParticipation(orgId, input.eventId, member.profileId);
  let row: Awaited<ReturnType<typeof createMemberCustomChecklistItem>>;
  try {
    row = await createMemberCustomChecklistItem({ ...input, orgId, userId: member.profileId });
  } catch (error) {
    if (isDatabaseConflictError(error) || (error instanceof Error && isDatabaseConflictError(error.cause))) {
      throw new ConflictError("A custom checklist item with this name already exists");
    }
    throw error;
  }
  if (!row) throw new NotFoundError("Checklist category");
  return c.json(customItemResponse(row), 201);
});

onboardingRouter.openapi(updateCustomItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:write");
  const member = requireMember(c);
  const row = await updateMemberCustomChecklistItem({
    ...c.req.valid("json"),
    itemId: c.req.valid("param").id,
    orgId,
    userId: member.profileId,
  });
  if (!row) throw new NotFoundError("Custom checklist item");
  return c.json(customItemResponse(row), 200);
});

onboardingRouter.openapi(deleteCustomItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:write");
  const member = requireMember(c);
  const row = await deleteMemberCustomChecklistItem({
    itemId: c.req.valid("param").id,
    orgId,
    userId: member.profileId,
  });
  if (!row) throw new NotFoundError("Custom checklist item");
  return c.json({ success: true as const }, 200);
});
