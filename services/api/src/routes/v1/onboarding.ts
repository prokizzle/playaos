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

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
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
    year: z.number().int(),
  })
  .openapi("MemberCustomChecklistItem");

const OnboardingProgressSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    userId: z.string(),
    itemId: z.string(),
    year: z.number().int(),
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
    year: z.number().int().optional().openapi({ description: "Camp year; defaults to the current calendar year" }),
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
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Checklist item not found" },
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
  const { userId, year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own progress rows.
  const rows = await listOnboardingProgress(orgId, {
    userId: scopeToMember(c, userId),
    year,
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
  const { userId, year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own rows.
  const rows = await listMemberCustomChecklistItems(orgId, {
    userId: scopeToMember(c, userId),
    year,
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
  const { completed, year } = c.req.valid("json");
  const result = await upsertOnboardingProgress({
    orgId,
    userId: member.profileId,
    itemId,
    completed,
    year: year ?? new Date().getFullYear(),
  });
  if (!result.ok) throw new NotFoundError("Checklist item");
  return c.json(
    {
      id: result.value.id,
      orgId: result.value.orgId,
      userId: result.value.userId,
      itemId: result.value.itemId,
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
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Item or category not found" },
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
          schema: z
            .object({
              categoryId: z.string().uuid(),
              name: z.string().trim().min(1).max(500),
              year: z.number().int(),
            })
            .strict(),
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
    year: row.year,
  };
}

onboardingRouter.openapi(createCustomItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "onboarding:write");
  const member = requireMember(c);
  const row = await createMemberCustomChecklistItem({ ...c.req.valid("json"), orgId, userId: member.profileId });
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
