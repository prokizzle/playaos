import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { EVENT_STATUSES, listOrgEvents } from "@playa-os/portal-data/org/events";

import { rejectInvalidScopeParams } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("EventsError");

export const EventSummarySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    status: z.enum(EVENT_STATUSES),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
    timezone: z.string().nullable(),
  })
  .openapi("EventSummary");

const listRoute = createRoute({
  method: "get",
  path: "/events",
  tags: ["Events"],
  summary: "List events",
  description:
    "The camp's events with the given status (default `published`), earliest first. Org-level read: no member token required.",
  security: [{ apiKey: [] }],
  request: { query: z.object({ status: z.enum(EVENT_STATUSES).default("published") }) },
  responses: {
    200: { content: { "application/json": { schema: z.array(EventSummarySchema) } }, description: "Events" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid status" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const eventsRouter = new OpenAPIHono();

eventsRouter.use("*", ...withApiKeyAndMember());

eventsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "org:read");
    const { status } = c.req.valid("query");
    return c.json(await listOrgEvents(orgId, { status }), 200);
  },
  rejectInvalidScopeParams,
);
