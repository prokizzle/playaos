import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  ApplicationMessagingError,
  getApplicationActivityForOrg,
  sendApplicationMessageForOrg,
} from "@playa-os/portal-data/applications/messaging";

import { ApiError } from "../../lib/errors";
import { eventReadOnlyOrForbidden403 } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errorResponses = {
  400: { description: "Invalid input", content: { "application/json": { schema: ErrorSchema } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
  403: { description: "Forbidden", content: { "application/json": { schema: ErrorSchema } } },
  404: { description: "Application not found", content: { "application/json": { schema: ErrorSchema } } },
  429: rateLimit429(ErrorSchema),
  503: { description: "Email unavailable", content: { "application/json": { schema: ErrorSchema } } },
};
const ActivitySchema = z
  .object({
    id: z.string(),
    type: z.enum(["audit", "message"]),
    timestamp: z.string(),
    action: z.string().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
    direction: z.enum(["inbound", "outbound"]).optional(),
    subject: z.string().optional(),
    body: z.string().optional(),
    fromEmail: z.string().optional(),
    actorName: z.string().optional(),
  })
  .openapi("ApplicationActivityItem");
const params = z.object({ id: z.string().uuid() });
const activityRoute = createRoute({
  method: "get",
  path: "/admin/applications/{id}/activity",
  tags: ["Applications"],
  summary: "Read combined application messages and audit activity",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params },
  responses: {
    ...errorResponses,
    200: {
      description: "Newest first",
      content: { "application/json": { schema: z.object({ data: z.array(ActivitySchema) }) } },
    },
  },
});
const messageRoute = createRoute({
  method: "post",
  path: "/admin/applications/{id}/messages",
  tags: ["Applications"],
  summary: "Send an application message and record its activity",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params,
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({ subject: z.string().trim().min(1).max(500), body: z.string().trim().min(1).max(100000) })
            .strict(),
        },
      },
    },
  },
  responses: {
    ...errorResponses,
    // An archived event refuses the send before any email goes out (ADR-132).
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    200: {
      description: "Email accepted",
      content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
    },
  },
});

function rethrow(error: unknown): never {
  if (error instanceof ApplicationMessagingError) {
    throw new ApiError(
      error.message,
      error.code === "not_found" ? "NOT_FOUND" : error.code === "validation" ? "VALIDATION" : "UNKNOWN",
      error.code === "not_found" ? 404 : error.code === "validation" ? 400 : 503,
    );
  }
  throw error;
}

export const applicationMessagingRouter = new OpenAPIHono();
applicationMessagingRouter.use("*", ...withApiKeyAndMember());
applicationMessagingRouter.openapi(activityRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  try {
    return c.json({ data: await getApplicationActivityForOrg(orgId, c.req.valid("param").id) }, 200);
  } catch (error) {
    rethrow(error);
  }
});
applicationMessagingRouter.openapi(messageRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  const actor = requireAdminMember(c);
  try {
    return c.json(
      await sendApplicationMessageForOrg({
        orgId,
        applicationId: c.req.valid("param").id,
        actorProfileId: actor.profileId,
        ...c.req.valid("json"),
      }),
      200,
    );
  } catch (error) {
    rethrow(error);
  }
});
