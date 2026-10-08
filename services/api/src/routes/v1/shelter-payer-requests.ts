import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  listPendingPayerRequests,
  requestPayerShelter,
  resolvePayerRequests,
} from "@playa-os/portal-data/shelters/payer-requests";

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: error } }, description: "Invalid input or camp year" },
  401: { content: { "application/json": { schema: error } }, description: "Member token required" },
  403: { content: { "application/json": { schema: error } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: error } }, description: "Not found" },
  409: { content: { "application/json": { schema: error } }, description: "Shelter at capacity" },
  429: rateLimit429(error),
};
const requestRoute = createRoute({
  method: "post",
  path: "/shelters/payer-requests",
  tags: ["Shelters"],
  summary: "Request a shelter from another member before they register it",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({ payerUserId: z.string().uuid(), year: z.number().int().optional() }).strict(),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ existingShelterId: z.string().nullable() }) } },
      description: "Existing shelter or pending request",
    },
    ...errors,
  },
});
const listRoute = createRoute({
  method: "get",
  path: "/shelters/payer-requests",
  tags: ["Shelters"],
  summary: "List the acting payer's pending shelter requests",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ year: z.coerce.number().int().optional() }) },
  responses: {
    200: {
      content: {
        "application/json": {
          schema: z.object({
            data: z.array(z.object({ assignmentId: z.string(), userId: z.string(), name: z.string().nullable() })),
          }),
        },
      },
      description: "Pending requests",
    },
    ...errors,
  },
});
const resolveRoute = createRoute({
  method: "post",
  path: "/shelters/payer-requests/resolve",
  tags: ["Shelters"],
  summary: "Resolve payer requests into the acting owner's shelter",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              shelterId: z.string().uuid(),
              decisions: z
                .array(z.object({ assignmentId: z.string().uuid(), approved: z.boolean() }).strict())
                .min(1)
                .max(100),
            })
            .strict(),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
      description: "Requests resolved",
    },
    ...errors,
  },
});
function fail(result: { code: string; error: string }): never {
  if (result.code === "not_found") throw new NotFoundError(result.error);
  if (result.code === "forbidden") throw new ForbiddenError(result.error);
  if (result.code === "conflict") throw new ConflictError(result.error);
  throw new ValidationError(result.error);
}
export const shelterPayerRequestsRouter = new OpenAPIHono();
shelterPayerRequestsRouter.use("*", ...withApiKeyAndMember());
shelterPayerRequestsRouter.openapi(requestRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const result = await requestPayerShelter({ ...c.req.valid("json"), orgId, userId: member.profileId });
  if (!result.ok) fail(result);
  return c.json(result.value, 200);
});
shelterPayerRequestsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  return c.json(
    { data: await listPendingPayerRequests({ ...c.req.valid("query"), orgId, userId: member.profileId }) },
    200,
  );
});
shelterPayerRequestsRouter.openapi(resolveRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const result = await resolvePayerRequests({ ...c.req.valid("json"), orgId, userId: member.profileId });
  if (!result.ok) fail(result);
  return c.json(result.value, 200);
});
