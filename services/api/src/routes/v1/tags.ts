import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  changeMemberTagAssignment,
  createMemberTag,
  deleteMemberTag,
  getMemberTags,
  InvalidMemberError,
  InvalidMemberTagError,
  listMemberTagAssignments,
  listMemberTagsWithMemberCount,
  setMemberTags,
  updateMemberTag,
} from "@playa-os/db";

import { ConflictError, isDatabaseConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { resolveMemberTarget } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const TagSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
    color: z.string().nullable(),
    createdAt: z.string().nullable(),
    orgId: z.string().uuid(),
  })
  .openapi("MemberTag");

const TagWithMemberCountSchema = TagSchema.extend({ memberCount: z.number().int() }).openapi(
  "MemberTagWithMemberCount",
);

const MemberTagAssignmentSchema = z
  .object({
    memberId: z.string().uuid(),
    tagId: z.string().uuid(),
    tag: z.object({ id: z.string().uuid(), name: z.string(), color: z.string().nullable() }),
  })
  .openapi("MemberTagAssignment");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("TagError");

const tagBodySchema = z.object({
  name: z.string().trim().min(1).openapi({ description: "Tag name (unique per camp)" }),
  description: z.string().trim().nullable().optional().openapi({ description: "Optional description" }),
  color: z.string().trim().nullable().optional().openapi({ description: "Optional color token (default: neutral)" }),
});

const badRequest400 = {
  content: { "application/json": { schema: ErrorSchema } },
  description: "Invalid request",
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/tags",
  tags: ["Tags"],
  summary: "List member tags",
  description: "Returns all member tags for the camp.",
  security: [{ apiKey: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(TagWithMemberCountSchema) } },
      description: "List of tags with assignment counts",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const listAssignmentsRoute = createRoute({
  method: "get",
  path: "/tags/assignments",
  tags: ["Tags"],
  summary: "List all member-tag assignments",
  description: "Admin-only bulk read for the camp. Requires members:read, a member token, and admin/super_admin.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(MemberTagAssignmentSchema) } },
      description: "Member-tag assignments for this camp",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Insufficient scope or not an admin",
    },
    429: rateLimit429(ErrorSchema),
  },
});

const createTagRoute = createRoute({
  method: "post",
  path: "/tags",
  tags: ["Tags"],
  summary: "Create a member tag",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: { content: { "application/json": { schema: tagBodySchema } } },
  },
  responses: {
    201: { content: { "application/json": { schema: TagSchema } }, description: "Created tag" },
    400: badRequest400,
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Duplicate tag name" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const updateTagRoute = createRoute({
  method: "patch",
  path: "/tags/{id}",
  tags: ["Tags"],
  summary: "Update a member tag",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Tag ID (uuid)" }) }),
    body: { content: { "application/json": { schema: tagBodySchema } } },
  },
  responses: {
    200: { content: { "application/json": { schema: TagSchema } }, description: "Updated tag" },
    400: badRequest400,
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Duplicate tag name" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Tag not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const deleteTagRoute = createRoute({
  method: "delete",
  path: "/tags/{id}",
  tags: ["Tags"],
  summary: "Delete a member tag",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Tag ID (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Deleted tag" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Tag not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const getMemberTagsRoute = createRoute({
  method: "get",
  path: "/members/{memberId}/tags",
  tags: ["Tags"],
  summary: "Get a member's tags",
  description: 'Requires a member token; a member may read only their own tags (use the id "me"), an admin anyone\'s.',
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({
      memberId: z
        .string()
        .uuid()
        .or(z.literal("me"))
        .openapi({ description: "Member profile ID (uuid), or 'me' for the acting member" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(TagSchema) } }, description: "Member's assigned tags" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const setMemberTagsRoute = createRoute({
  method: "put",
  path: "/members/{memberId}/tags",
  tags: ["Tags"],
  summary: "Set a member's tags",
  description: "Replaces the member's full tag set. Every tagId must be an org-owned tag.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ memberId: z.string().uuid().openapi({ description: "Member profile ID (uuid)" }) }),
    body: {
      content: {
        "application/json": {
          schema: z.object({
            tagIds: z.array(z.string().uuid()).openapi({ description: "Full set of tag IDs to assign" }),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(TagSchema) } }, description: "Member's updated tags" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "A tagId is not an org-owned tag" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found in this org" },
    429: rateLimit429(ErrorSchema),
  },
});

export const tagsRouter = new OpenAPIHono();

// Tag reads are org-level; every write requires an active admin member.
tagsRouter.use("*", ...withApiKeyAndMember());

tagsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const rows = await listMemberTagsWithMemberCount(orgId);
  return c.json(
    rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      color: t.color,
      createdAt: t.createdAt,
      orgId: t.orgId,
      memberCount: t.memberCount,
    })),
    200,
  );
});

tagsRouter.openapi(listAssignmentsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  return c.json(await listMemberTagAssignments(orgId), 200);
});

tagsRouter.openapi(createTagRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const body = c.req.valid("json");
  const tag = await tagConflict(() =>
    createMemberTag(orgId, {
      name: body.name,
      description: body.description ?? null,
      color: body.color ?? null,
    }),
  );
  // A missing row means the insert/readback failed server-side, not a client
  // error. Let it surface as a 500 via the global error handler (mirrors
  // createBike's "Created bike could not be read back").
  if (!tag) throw new Error("Created tag could not be read back");
  return c.json(
    {
      id: tag.id,
      name: tag.name,
      description: tag.description,
      color: tag.color,
      createdAt: tag.createdAt,
      orgId: tag.orgId,
    },
    201,
  );
});

tagsRouter.openapi(updateTagRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  // Pass through `undefined` for omitted fields so PATCH leaves them unchanged
  // rather than clearing description / resetting color to neutral.
  const tag = await tagConflict(() =>
    updateMemberTag(id, orgId, {
      name: body.name,
      description: body.description,
      color: body.color,
    }),
  );
  if (!tag) {
    return c.json({ error: "Tag not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(
    {
      id: tag.id,
      name: tag.name,
      description: tag.description,
      color: tag.color,
      createdAt: tag.createdAt,
      orgId: tag.orgId,
    },
    200,
  );
});

tagsRouter.openapi(deleteTagRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const tag = await deleteMemberTag(id, orgId);
  if (!tag) {
    return c.json({ error: "Tag not found", code: "NOT_FOUND" }, 404);
  }
  return c.json({ id: tag.id }, 200);
});

tagsRouter.openapi(getMemberTagsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  // Member-scoped (PLA-1195): a member may only read their own tags.
  const memberId = resolveMemberTarget(c, c.req.valid("param").memberId);
  const rows = await getMemberTags(memberId, orgId);
  return c.json(
    rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      color: t.color,
      createdAt: t.createdAt,
      orgId: t.orgId,
    })),
    200,
  );
});

tagsRouter.openapi(setMemberTagsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const admin = requireAdminMember(c);
  const { memberId } = c.req.valid("param");
  const { tagIds } = c.req.valid("json");
  try {
    await setMemberTags({ memberId, orgId, tagIds, assignedBy: admin.profileId });
  } catch (err) {
    if (err instanceof InvalidMemberError) {
      return c.json({ error: err.message, code: err.code }, 404);
    }
    if (err instanceof InvalidMemberTagError) {
      return c.json({ error: err.message, code: err.code }, 400);
    }
    throw err;
  }
  const rows = await getMemberTags(memberId, orgId);
  return c.json(
    rows.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      color: t.color,
      createdAt: t.createdAt,
      orgId: t.orgId,
    })),
    200,
  );
});

async function tagConflict<T>(write: () => Promise<T>, message = "A tag with this name already exists"): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isDatabaseConflictError(error) || (error instanceof Error && isDatabaseConflictError(error.cause))) {
      throw new ConflictError(message);
    }
    throw error;
  }
}

for (const method of ["post", "delete"] as const) {
  const route = createRoute({
    method,
    path: "/members/{memberId}/tags/{tagId}",
    tags: ["Tags"],
    summary: method === "post" ? "Assign a member tag" : "Remove a member tag",
    description:
      "Requires members:write and an active admin member token. Both member and tag must belong to the camp.",
    security: [{ apiKey: [], memberToken: [] }],
    request: { params: z.object({ memberId: z.string().uuid(), tagId: z.string().uuid() }) },
    responses: {
      200: {
        content: {
          "application/json": { schema: z.object({ memberId: z.string().uuid(), tagId: z.string().uuid() }) },
        },
        description: "Assignment changed",
      },
      401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
      403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
      404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member or tag not found" },
      409: { content: { "application/json": { schema: ErrorSchema } }, description: "Member already has this tag" },
      429: rateLimit429(ErrorSchema),
    },
  });
  tagsRouter.openapi(route, async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const admin = requireAdminMember(c);
    const { memberId, tagId } = c.req.valid("param");
    try {
      const result = await tagConflict(
        () =>
          changeMemberTagAssignment({
            memberId,
            tagId,
            orgId,
            assignedBy: admin.profileId,
            remove: method === "delete",
          }),
        "Member already has this tag",
      );
      return c.json(result, 200);
    } catch (error) {
      if (error instanceof InvalidMemberError) throw new NotFoundError("Member", memberId);
      if (error instanceof InvalidMemberTagError) throw new NotFoundError("Tag", tagId);
      throw error;
    }
  });
}
