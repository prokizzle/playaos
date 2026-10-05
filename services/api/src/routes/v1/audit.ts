import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getApplicationAuditLogById, listApplicationAuditLogs, listEmailLogs, listWebhookLogs } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ApplicationAuditLogSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    applicationId: z.string().uuid(),
    actorUserId: z.string().uuid().nullable(),
    action: z.string(),
    details: z.unknown(),
    createdAt: z.string().nullable(),
  })
  .openapi("ApplicationAuditLog");

const EmailLogSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    userId: z.string().uuid().nullable(),
    /** Recipient display name, joined from the profile (PLA-1338). */
    userName: z.string().nullable(),
    emailType: z.string(),
    subject: z.string(),
    status: z.string(),
    sentAt: z.string().nullable(),
    openedAt: z.string().nullable(),
    clickedAt: z.string().nullable(),
  })
  .openapi("EmailLog");

type EmailLogRow = Awaited<ReturnType<typeof listEmailLogs>>[number];

/** Flatten the joined profile name into `userName` for the audit timeline. */
function presentEmailLog({ profile, ...row }: EmailLogRow) {
  return { ...row, userName: profile?.name ?? null };
}

const WebhookLogSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    provider: z.string(),
    eventType: z.string(),
    processingStatus: z.string().nullable(),
    errorMessage: z.string().nullable(),
    createdAt: z.string().nullable(),
  })
  .openapi("WebhookLog");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("AuditError");

const listApplicationLogsRoute = createRoute({
  method: "get",
  path: "/audit/application-logs",
  tags: ["Audit"],
  summary: "List application audit logs",
  description: "Who changed an application and when. Requires the audit:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      applicationId: z.string().uuid().optional().openapi({ description: "Filter to one application" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: {
        "application/json": { schema: paginatedResponse(ApplicationAuditLogSchema, "ApplicationAuditLogList") },
      },
      description: "Application audit logs",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getApplicationLogRoute = createRoute({
  method: "get",
  path: "/audit/application-logs/{id}",
  tags: ["Audit"],
  summary: "Get one application audit log",
  description: "Requires the audit:read scope.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Audit log ID (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: ApplicationAuditLogSchema } }, description: "Audit log" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const listEmailLogsRoute = createRoute({
  method: "get",
  path: "/audit/email-logs",
  tags: ["Audit"],
  summary: "List outbound email logs",
  description: "Operational send log from the portal audit page. Requires the audit:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      emailType: z.string().optional().openapi({ description: "Filter by email type" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: paginatedResponse(EmailLogSchema, "EmailLogList") } },
      description: "Email logs",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const listWebhookLogsRoute = createRoute({
  method: "get",
  path: "/audit/webhook-logs",
  tags: ["Audit"],
  summary: "List inbound webhook logs",
  description: "Payload is omitted — it can hold secrets. Requires the audit:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      provider: z.string().optional().openapi({ description: "Filter by provider" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: paginatedResponse(WebhookLogSchema, "WebhookLogList") } },
      description: "Webhook logs",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const auditRouter = new OpenAPIHono();

// Org-level (ADR-086): the audit log is an admin surface — the key acts as the camp, no member token.
auditRouter.use("*", ...withApiKey());

function serializeApplicationLog(row: NonNullable<Awaited<ReturnType<typeof getApplicationAuditLogById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    applicationId: row.applicationId,
    actorUserId: row.actorUserId,
    action: row.action,
    details: row.details,
    createdAt: row.createdAt,
  };
}

auditRouter.openapi(listApplicationLogsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "audit:read");
  const { applicationId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listApplicationAuditLogs(orgId, { applicationId, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeApplicationLog), nextCursor: page.nextCursor }, 200);
});

auditRouter.openapi(getApplicationLogRoute, async (c) => {
  const { orgId } = requireApiScope(c, "audit:read");
  const { id } = c.req.valid("param");
  const row = await getApplicationAuditLogById(id, orgId);
  if (!row) throw new NotFoundError("Audit log", id);
  return c.json(serializeApplicationLog(row), 200);
});

auditRouter.openapi(listEmailLogsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "audit:read");
  const { emailType, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listEmailLogs(orgId, { emailType, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(presentEmailLog), nextCursor: page.nextCursor }, 200);
});

auditRouter.openapi(listWebhookLogsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "audit:read");
  const { provider, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listWebhookLogs(orgId, { provider, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
});
