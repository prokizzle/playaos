import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getAdminWebhooks,
  matchFailedWebhook,
  rankWebhookCandidates,
  retryFailedWebhooks,
  retryWebhook,
  WebhookAdminError,
} from "@playa-os/portal-data/givebutter/webhook-admin";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { description: "Invalid request", content: { "application/json": { schema: ErrorSchema } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
  403: { description: "Forbidden", content: { "application/json": { schema: ErrorSchema } } },
  404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
  409: { description: "Invalid webhook state", content: { "application/json": { schema: ErrorSchema } } },
  429: rateLimit429(ErrorSchema),
};
function apiError(error: unknown): never {
  if (error instanceof WebhookAdminError) {
    if (error.code === "not_found") throw new NotFoundError("Webhook or profile");
    if (error.code === "conflict") throw new ConflictError(error.message);
    throw new ValidationError(error.message);
  }
  throw error;
}
const security = [{ apiKey: [], memberToken: [] }];
const tags = ["Webhook Administration"];
const idParams = z.object({ id: z.string().uuid() });
const queued = z.object({ queued: z.literal(true) });
const candidatesBody = z.object({
  firstName: z.string().max(200).nullable(),
  lastName: z.string().max(200).nullable(),
  phone: z.string().max(100).nullable(),
});
const candidate = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  status: z.string(),
  signals: z.object({ name: z.enum(["exact", "partial", "none"]), phone: z.enum(["exact", "none"]) }),
  score: z.number(),
});
const matchBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("candidate"), profileId: z.string().uuid() }),
  z.object({ kind: z.literal("email"), email: z.string().trim().email() }),
]);
const listRoute = createRoute({
  method: "get",
  path: "/admin/webhooks",
  tags,
  security,
  summary: "Read tenant webhook logs and queue status",
  responses: {
    200: {
      description: "Webhook administration",
      content: {
        "application/json": {
          schema: z.object({
            logs: z.array(
              z.object({
                id: z.string().uuid(),
                provider: z.string(),
                eventType: z.string(),
                processingStatus: z.string().nullable(),
                errorMessage: z.string().nullable(),
                createdAt: z.string().nullable(),
                processedAt: z.string().nullable(),
                payload: z.unknown(),
              }),
            ),
            queueStatus: z.array(
              z.object({
                queueName: z.string(),
                queueDepth: z.number(),
                maxReadCount: z.number(),
                oldestEnqueuedAt: z.string().nullable(),
                archivedCount: z.number(),
                latestArchivedAt: z.string().nullable(),
              }),
            ),
          }),
        },
      },
    },
    ...errors,
  },
});
const candidatesRoute = createRoute({
  method: "post",
  path: "/admin/webhooks/candidates",
  tags,
  security,
  summary: "Rank tenant profiles for a payer",
  request: { body: { required: true, content: { "application/json": { schema: candidatesBody } } } },
  responses: {
    200: { description: "Candidates", content: { "application/json": { schema: z.array(candidate) } } },
    ...errors,
  },
});
const retryRoute = createRoute({
  method: "post",
  path: "/admin/webhooks/{id}/retry",
  tags,
  security,
  summary: "Queue a failed webhook for idempotent replay",
  request: { params: idParams },
  responses: { 200: { description: "Replay queued", content: { "application/json": { schema: queued } } }, ...errors },
});
const matchRoute = createRoute({
  method: "post",
  path: "/admin/webhooks/{id}/match",
  tags,
  security,
  summary: "Match a failed webhook to an active tenant profile and queue replay",
  request: { params: idParams, body: { required: true, content: { "application/json": { schema: matchBody } } } },
  responses: {
    200: { description: "Matched replay queued", content: { "application/json": { schema: queued } } },
    ...errors,
  },
});
const retryAllRoute = createRoute({
  method: "post",
  path: "/admin/webhooks/retry-failed",
  tags,
  security,
  summary: "Queue failed tenant Givebutter webhooks",
  responses: {
    200: {
      description: "Queue result",
      content: { "application/json": { schema: z.object({ queued: z.number(), failed: z.number() }) } },
    },
    ...errors,
  },
});
export const webhookAdminRouter = new OpenAPIHono();
webhookAdminRouter.use("*", ...withApiKeyAndMember());
webhookAdminRouter.openapi(listRoute, async (c) => {
  c.header("Cache-Control", "no-store");
  const { orgId } = requireApiScope(c, "audit:read");
  requireAdminMember(c);
  return c.json(await getAdminWebhooks(orgId).catch(apiError), 200);
});
webhookAdminRouter.openapi(candidatesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "audit:read");
  requireAdminMember(c);
  return c.json(await rankWebhookCandidates(orgId, c.req.valid("json")).catch(apiError), 200);
});
webhookAdminRouter.openapi(retryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  return c.json(await retryWebhook(orgId, c.req.valid("param").id, actor.profileId).catch(apiError), 200);
});
webhookAdminRouter.openapi(matchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  return c.json(
    await matchFailedWebhook(orgId, c.req.valid("param").id, actor.profileId, c.req.valid("json")).catch(apiError),
    200,
  );
});
webhookAdminRouter.openapi(retryAllRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  const actor = requireAdminMember(c);
  return c.json(await retryFailedWebhooks(orgId, actor.profileId).catch(apiError), 200);
});
