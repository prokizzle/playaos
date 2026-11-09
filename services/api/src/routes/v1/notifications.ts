import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createNotification,
  getMemberInbox,
  getNotificationById,
  InboxNotificationNotFoundError,
  InvalidNotificationRecipientError,
  listNotifications,
  markMemberInboxRead,
} from "@playa-os/db";
import { adminPushHistory, dispatchAdminPush } from "@playa-os/portal-data/notifications/admin-dispatch";
import { getNotificationsLastSeenAt, markNotificationsSeen } from "@playa-os/portal-data/notifications/inbox";
import { NotFoundError as PortalNotFoundError } from "@playa-os/portal-infra/errors";

import { rejectInvalidScopeParams, resolveRequestEventScope } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, requireMember, scopeToMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/**
 * Optional event of an admin push or its history (playa-0i3qp.11.4.10). Only `eventId`, never a
 * year: org-wide versus one event is the caller's choice, not something a year can resolve
 * (ADR-132 rule 3 exception). Archived and draft events are allowed, since a push writes no
 * event data.
 */
const pushEventId = z
  .string()
  .uuid()
  .optional()
  .openapi({
    description:
      "Limit to one event's member-visible participants (dispatch) or pushes (history). Omit for the whole camp; " +
      "a year is not accepted, because the whole camp and one event are different audiences. Archived and draft " +
      "events are allowed. An event outside the camp is 404.",
  });

/** 404s an event outside the org; returns the id for an event push or history read. */
async function pushEventScope(orgId: string, eventId: string | undefined): Promise<string | undefined> {
  if (!eventId) return undefined;
  const scope = await resolveRequestEventScope(orgId, { eventId });
  return scope.kind === "event" ? scope.event.id : undefined;
}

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

const seenRoute = createRoute({
  method: "put",
  path: "/notifications/seen",
  tags: ["Notifications"],
  summary: "Mark notifications as seen",
  description: "Sets the acting member's notification high-water mark to now. Requires a member token (PLA-1261).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ seenAt: z.string() }) } },
      description: "Marked seen",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/notifications",
  tags: ["Notifications"],
  summary: "List notification log entries",
  description:
    "List notification log entries, optionally filtered by category, status and/or recipient. Newest first. Requires a member token; members see only entries addressed to them, admins may filter by any recipient or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      category: z.string().min(1).optional().openapi({ description: "Filter by category" }),
      status: z.string().min(1).optional().openapi({ description: "Filter by status" }),
      recipientId: z.string().uuid().optional().openapi({
        description: "Only entries addressed to this member profile ID (admins only; members are pinned to self)",
      }),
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
    429: rateLimit429(ErrorSchema),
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
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/notifications/{id}",
  tags: ["Notifications"],
  summary: "Get a notification log entry by ID",
  security: [{ apiKey: [], memberToken: [] }],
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
    429: rateLimit429(ErrorSchema),
  },
});

export const notificationsRouter = new OpenAPIHono();

// POST /notifications (the camp sending) stays org-level; the reads are member-scoped.
notificationsRouter.use("*", ...withApiKeyAndMember());

notificationsRouter.openapi(
  createRoute({
    method: "post",
    path: "/notifications/dispatch",
    tags: ["Notifications"],
    summary: "Queue a camp device push broadcast",
    security: [{ apiKey: [], memberToken: [] }],
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: z
              .object({
                audience: z.enum(["all", "member", "admin"]).optional(),
                role: z.enum(["all", "member", "admin"]).optional(),
                userIds: z.array(z.string().uuid()).max(1000).optional(),
                eventId: pushEventId,
                category: z.string().min(1).max(100).optional(),
                data: z.record(z.string(), z.unknown()).optional(),
                title: z.string().trim().min(1).max(100),
                body: z.string().trim().min(1).max(500),
              })
              // Strict, so a `year` (or any unknown key) is 400 rather than silently stripped,
              // which would turn an intended event push into a camp-wide one.
              .strict(),
          },
        },
      },
    },
    responses: {
      400: { description: "Invalid request body", content: { "application/json": { schema: ErrorSchema } } },
      404: {
        description: "Recipient or event not found",
        content: { "application/json": { schema: ErrorSchema } },
      },
      401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
      403: { description: "Forbidden", content: { "application/json": { schema: ErrorSchema } } },
      429: rateLimit429(ErrorSchema),
      202: {
        description: "Queued for Expo delivery",
        content: {
          "application/json": { schema: z.object({ queued: z.literal(true), recipientCount: z.number().int() }) },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const actor = requireAdminMember(c);
    const { eventId: requestedEventId, ...input } = c.req.valid("json");
    const eventId = await pushEventScope(orgId, requestedEventId);
    try {
      return c.json(await dispatchAdminPush({ orgId, actorProfileId: actor.profileId, ...input, eventId }), 202);
    } catch (error) {
      if (error instanceof InvalidNotificationRecipientError)
        return c.json({ error: error.message, code: error.code }, 404);
      if (error instanceof PortalNotFoundError) return c.json({ error: error.message, code: "NOT_FOUND" }, 404);
      throw error;
    }
  },
  rejectInvalidScopeParams,
);

notificationsRouter.openapi(
  createRoute({
    method: "get",
    path: "/notifications/history",
    tags: ["Notifications"],
    security: [{ apiKey: [], memberToken: [] }],
    request: {
      query: z
        .object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          offset: z.coerce.number().int().min(0).default(0),
          eventId: pushEventId,
        })
        // Strict like the dispatch body: a `year` would otherwise be dropped and the whole camp's
        // history returned as if it were one event's.
        .strict(),
    },
    responses: {
      400: { description: "Invalid query", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Event not found", content: { "application/json": { schema: ErrorSchema } } },
      200: {
        description: "Camp notification history",
        content: {
          "application/json": { schema: z.object({ notifications: z.array(NotificationSchema), total: z.number() }) },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const { eventId: requestedEventId, ...page } = c.req.valid("query");
    const result = await adminPushHistory(orgId, { ...page, eventId: await pushEventScope(orgId, requestedEventId) });
    return c.json({ notifications: result.notifications.map(mapNotification), total: result.total }, 200);
  },
  rejectInvalidScopeParams,
);

const InboxMessageSchema = z
  .object({
    id: z.string().uuid(),
    category: z.string(),
    title: z.string(),
    body: z.string(),
    data: z.object({ link: z.string() }).nullable(),
    sentAt: z.string().nullable(),
    createdAt: z.string(),
    readAt: z.string().nullable(),
  })
  .openapi("MemberInboxNotification");

notificationsRouter.openapi(
  createRoute({
    method: "get",
    path: "/notifications/inbox",
    tags: ["Notifications"],
    summary: "Read the acting member's sent-message inbox",
    security: [{ apiKey: [], memberToken: [] }],
    request: {
      query: z.object({
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce
          .number()
          .int()
          .min(0)
          .max(Number.MAX_SAFE_INTEGER - 100)
          .default(0),
      }),
    },
    responses: {
      200: {
        description: "Own inbox page and whole-inbox counts",
        content: {
          "application/json": {
            schema: z.object({
              notifications: z.array(InboxMessageSchema),
              total: z.number().int(),
              unreadCount: z.number().int(),
            }),
          },
        },
      },
      400: { description: "Invalid pagination", content: { "application/json": { schema: ErrorSchema } } },
      401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
      403: { description: "Insufficient scope", content: { "application/json": { schema: ErrorSchema } } },
      429: rateLimit429(ErrorSchema),
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { limit, offset } = c.req.valid("query");
    return c.json(await getMemberInbox(orgId, member.profileId, limit, offset), 200);
  },
);

notificationsRouter.openapi(
  createRoute({
    method: "put",
    path: "/notifications/inbox/read",
    tags: ["Notifications"],
    summary: "Acknowledge specific messages in the acting member's inbox",
    security: [{ apiKey: [], memberToken: [] }],
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: z
              .object({
                notificationIds: z.array(z.string().uuid()).min(1).max(100),
              })
              .strict(),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Acknowledged",
        content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
      },
      400: { description: "Invalid IDs", content: { "application/json": { schema: ErrorSchema } } },
      401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
      403: { description: "Insufficient scope", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Message not in own inbox", content: { "application/json": { schema: ErrorSchema } } },
      429: rateLimit429(ErrorSchema),
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    try {
      await markMemberInboxRead(orgId, member.profileId, c.req.valid("json").notificationIds);
      return c.json({ success: true as const }, 200);
    } catch (error) {
      if (error instanceof InboxNotificationNotFoundError)
        return c.json({ error: error.message, code: "NOT_FOUND" }, 404);
      throw error;
    }
  },
);

notificationsRouter.openapi(seenRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  await markNotificationsSeen({ orgId, profileId: member.profileId });
  const seenAt = await getNotificationsLastSeenAt({ orgId, profileId: member.profileId });
  return c.json({ seenAt: seenAt ?? new Date().toISOString() }, 200);
});

notificationsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { category, status, recipientId, limit, offset } = c.req.valid("query");
  // Member-scoped (PLA-1195): non-admins only see entries addressed to them.
  const rows = await listNotifications(orgId, {
    category,
    status,
    recipientId: scopeToMember(c, recipientId),
    limit,
    offset,
  });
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
  const member = requireMember(c);
  const row = await getNotificationById(id, orgId);
  // A notification has many recipients; a non-admin must be one of them.
  if (!row || !(isActiveAdminMember(member) || row.userIds.includes(member.profileId))) {
    return c.json({ error: "Notification not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(mapNotification(row), 200);
});
