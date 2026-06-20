import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getProfileById, listProfiles } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { presentMember, presentMemberSummary } from "./member-presenter";
import { MemberSchema, MembersErrorSchema } from "./members-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const MembersListResponseSchema = paginatedResponse(MemberSchema, "MembersListResponse");

const listRoute = createRoute({
  method: "get",
  path: "/members",
  tags: ["Members"],
  summary: "List camp members",
  description: "List camp members, optionally filtered by role or status.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      role: z
        .enum(["member", "admin", "applicant", "super_admin"])
        .optional()
        .openapi({ description: "Filter by role" }),
      status: z.string().optional().openapi({ description: "Filter by status" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MembersListResponseSchema } },
      description: "List of members",
    },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/members/{id}",
  tags: ["Members"],
  summary: "Get a member by ID",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Member profile ID (uuid)" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MemberSchema } },
      description: "Member profile",
    },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Member not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

export const membersRouter = new OpenAPIHono();

membersRouter.use("*", ...withApiKey());

membersRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { role, status, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const members = await listProfiles(orgId, { role, status, limit: limit + 1, offset });
  const page = paginate(members, limit, offset);
  return c.json({ data: page.data.map(presentMemberSummary), nextCursor: page.nextCursor }, 200);
});

membersRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const m = await getProfileById(id, orgId);
  if (!m) {
    return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(presentMember(m), 200);
});
