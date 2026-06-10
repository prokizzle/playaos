import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createNotification,
  getNotificationById,
  InvalidNotificationRecipientError,
  listNotifications,
} from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

const NotificationSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    userIds: z.array(z.string().uuid()),
    category: z.string(),
    title: z.string(),
    body: z.string(),
    data: z.record(z.string(), z.unknown()).nullable(),
    status: z.string().nullable(),
    sentAt: z.string().nullable(),
    error: z.string().nullable(),
    createdAt: z.string(),
  })
  .openapi("Notification");

const CreateNotificationSchema = z
  .object({
    userIds: z.array(z.string().uuid()).openapi({ description: "Recipient member profile IDs" }),
    category: z.string().min(1).max(100).openapi({ description: "Notification category" }),
    title: z.string().min(1).max(100).openapi({ description: "Notification title" }),
    body: z.string().min(1).max(500).openapi({ description: "Notification body" }),
    data: z.record(z.string(), z.unknown()).optional().openapi({ description: "Arbitrary metadata" }),
  })
  .openapi("CreateNotification");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("NotificationError");

function mapNotification(row: {
  id: string;
  orgId: string;
  userIds: string[];
  category: string;
  title: string;
  body: string;
  data: unknown;
  status: string | null;
  sentAt: string | null;
  error: string | null;
  createdAt: string;
}) {
  return {
    id: row.id,
    orgId: row.orgId,
    userIds: row.userIds,
    category: row.category,
    title: row.title,
    body: row.body,
    data: (row.data as Record<string, unknown> | null) ?? null,
    status: row.status,
    sentAt: row.sentAt,
    error: row.error,
    createdAt: row.createdAt,
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/notifications",
  tags: ["Notifications"],
  summary: "List notification log entries",
  description: "List notification log entries, optionally filtered by category and/or status. Newest first.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      category: z.string().min(1).optional().openapi({ description: "Filter by category" }),
      status: z.string().min(1).optional().openapi({ description: "Filter by status" }),
      limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ description: "Max rows (default 50)" }),
      offset: z.coerce.number().int().min(0).default(0).openapi({ description: "Rows to skip (default 0)" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(NotificationSchema) } },
      description: "List of notification log entries",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/notifications",
  tags: ["Notifications"],
  summary: "Create a notification log entry",
  description: "Record a notification log entry for the org.",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: { "application/json": { schema: CreateNotificationSchema } },
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: NotificationSchema } },
      description: "Created notification log entry",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request body" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "A recipient is not in this org" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/notifications/{id}",
  tags: ["Notifications"],
  summary: "Get a notification log entry by ID",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Notification log entry ID (uuid)" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: NotificationSchema } },
      description: "Notification log entry",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

export const notificationsRouter = new OpenAPIHono();

notificationsRouter.use("*", ...withApiKey());

notificationsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { category, status, limit, offset } = c.req.valid("query");
  const rows = await listNotifications(orgId, { category, status, limit, offset });
  return c.json(rows.map(mapNotification), 200);
});

notificationsRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { userIds, category, title, body, data } = c.req.valid("json");
  try {
    const row = await createNotification({ orgId, userIds, category, title, body, data });
    return c.json(mapNotification(row), 201);
  } catch (err) {
    if (err instanceof InvalidNotificationRecipientError) {
      return c.json({ error: err.message, code: err.code }, 404);
    }
    throw err;
  }
});

notificationsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const row = await getNotificationById(id, orgId);
  if (!row) {
    return c.json({ error: "Notification not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(mapNotification(row), 200);
});
