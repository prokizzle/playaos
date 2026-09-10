import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createGroupWithLeader,
  listGroupRoster,
  listGroups,
  requireOrgGroup,
} from "@playa-os/portal-data/queries/member-groups-admin";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const GroupSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    leaderProfileId: z.string().nullable(),
    leaderName: z.string().nullable(),
    leaderEmail: z.string().nullable(),
    memberCount: z.number().int(),
    createdAt: z.string().nullable(),
  })
  .openapi("MemberGroup");

const RosterRowSchema = z
  .object({
    membershipId: z.string(),
    profileId: z.string(),
    role: z.string(),
    status: z.string(),
    name: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    email: z.string().nullable(),
    profileStatus: z.string().nullable(),
  })
  .openapi("MemberGroupRosterRow");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("MemberGroupError");

const listRoute = createRoute({
  method: "get",
  path: "/groups",
  tags: ["Groups"],
  summary: "List member groups",
  security: [{ apiKey: [] }],
  responses: {
    200: { content: { "application/json": { schema: z.array(GroupSchema) } }, description: "Groups" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRosterRoute = createRoute({
  method: "get",
  path: "/groups/{id}",
  tags: ["Groups"],
  summary: "Get a group's roster",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Group ID" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(RosterRowSchema) } }, description: "Roster" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Group not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/groups",
  tags: ["Groups"],
  summary: "Create a member group with a leader",
  security: [{ apiKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1).openapi({ description: "Group name" }),
            leaderProfileId: z.string().uuid().openapi({ description: "Leader profile ID" }),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Created group" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Member already in a group" },
    429: rateLimit429(ErrorSchema),
  },
});

export const groupsRouter = new OpenAPIHono();

// Org-level (ADR-086): households/crews are camp-visible — no member token.
groupsRouter.use("*", ...withApiKey());

groupsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  return c.json(await listGroups(orgId), 200);
});

groupsRouter.openapi(getRosterRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  try {
    await requireOrgGroup(id, orgId);
  } catch (err) {
    if (err instanceof NotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    throw err;
  }
  return c.json(await listGroupRoster(id, orgId), 200);
});

groupsRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const body = c.req.valid("json");
  try {
    const group = await createGroupWithLeader({
      orgId,
      name: body.name,
      leaderProfileId: body.leaderProfileId,
    });
    return c.json(group, 201);
  } catch (err) {
    if (err instanceof ValidationError) return c.json({ error: err.message, code: "VALIDATION" }, 400);
    if (err instanceof NotFoundError) return c.json({ error: err.message, code: "NOT_FOUND" }, 404);
    if (err instanceof ConflictError) return c.json({ error: err.message, code: "CONFLICT" }, 409);
    throw err;
  }
});
