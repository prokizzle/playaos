import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  decideShelterJoin,
  listShelterInviteCandidates,
  previewShelterJoin,
  requestShelterJoin,
  ShelterSocialError,
  searchShelterMembers,
} from "@playa-os/portal-data/shelters/social";

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: error } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: error } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: error } }, description: "Forbidden or expired token" },
  404: { content: { "application/json": { schema: error } }, description: "Not found" },
  409: { content: { "application/json": { schema: error } }, description: "Shelter capacity or request conflict" },
  429: rateLimit429(error),
};
const params = z.object({ id: z.string().uuid() });
const token = z.string().min(1).max(2048);
const requestRoute = createRoute({
  method: "post",
  path: "/shelters/{id}/request-join",
  tags: ["Shelters"],
  summary: "Request shelter membership and email its owner a signed confirmation link",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params },
  responses: {
    200: { content: { "application/json": { schema: z.object({ id: z.string() }) } }, description: "Pending request" },
    ...errors,
  },
});
const candidatesRoute = createRoute({
  method: "get",
  path: "/shelters/{id}/invite-candidates",
  tags: ["Shelters"],
  summary: "List attending invite candidates for the acting shelter owner",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(
              z.object({
                id: z.string(),
                firstName: z.string(),
                lastName: z.string(),
                name: z.string().nullable(),
                email: z.string().nullable(),
                profilePhotoPath: z.string().nullable(),
              }),
            ),
          }),
        },
      },
      description: "Owner-only candidates",
    },
    ...errors,
  },
});
const previewRoute = createRoute({
  method: "get",
  path: "/shelters/join-requests/preview",
  tags: ["Shelters"],
  summary: "Preview a signed shelter request",
  security: [{ apiKey: [] }],
  request: { query: z.object({ token }) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            shelterName: z.string().nullable(),
            requesterName: z.string().nullable(),
            status: z.string().nullable(),
          }),
        },
      },
      description: "Request details",
    },
    ...errors,
  },
});
const decisionRoute = createRoute({
  method: "post",
  path: "/shelters/join-requests/decision",
  tags: ["Shelters"],
  summary: "Resolve a signed shelter request without a member session",
  security: [{ apiKey: [] }],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: z.object({ token, approved: z.boolean() }).strict() } },
    },
  },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ success: z.literal(true), status: z.enum(["confirmed", "declined"]) }),
        },
      },
      description: "Request resolved",
    },
    ...errors,
  },
});
async function run<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof ShelterSocialError)) throw error;
    if (error.code === "not_found") throw new NotFoundError(error.message);
    if (error.code === "forbidden") throw new ForbiddenError(error.message);
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
}
export const shelterSocialRouter = new OpenAPIHono();
shelterSocialRouter.use("*", ...withApiKeyAndMember());
shelterSocialRouter.openapi(requestRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  return c.json(
    await run(() => requestShelterJoin({ orgId, userId: member.profileId, shelterId: c.req.valid("param").id })),
    200,
  );
});
shelterSocialRouter.openapi(candidatesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  return c.json(
    {
      data: await run(() =>
        listShelterInviteCandidates({ orgId, userId: member.profileId, shelterId: c.req.valid("param").id }),
      ),
    },
    200,
  );
});
shelterSocialRouter.openapi(previewRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  return c.json(await run(() => previewShelterJoin({ orgId, token: c.req.valid("query").token })), 200);
});
shelterSocialRouter.openapi(decisionRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  return c.json(await run(() => decideShelterJoin({ ...c.req.valid("json"), orgId })), 200);
});

const searchRoute = createRoute({
  method: "get",
  path: "/shelters/member-search",
  tags: ["Shelters"],
  summary: "Search name-only shelter member candidates",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ q: z.string().trim().min(1).max(200) }) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({ data: z.array(z.object({ id: z.string(), name: z.string().nullable() })) }),
        },
      },
      description: "Up to ten same-camp members",
    },
    ...errors,
  },
});
shelterSocialRouter.openapi(searchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  return c.json(
    { data: await searchShelterMembers({ orgId, userId: member.profileId, q: c.req.valid("query").q }) },
    200,
  );
});
