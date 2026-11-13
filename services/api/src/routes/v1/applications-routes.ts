import { createRoute, z } from "@hono/zod-openapi";

import { paginatedResponse, paginationQuery } from "../../lib/cursor";
import { eventRequired409, eventScopeQuery } from "../../lib/event-scope";
import { APPLICATION_STATUSES, ApplicationErrorSchema, ApplicationSchema } from "./applications-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const ApplicationsListResponseSchema = paginatedResponse(ApplicationSchema, "ApplicationsListResponse");

export const listApplicationsRoute = createRoute({
  method: "get",
  path: "/applications",
  tags: ["Applications"],
  summary: "List camp applications",
  description:
    "List applications with optional status and event filters. Includes profile info and custom fields. Requires a member token; applicants and members see only their own application, admins the whole camp. Scoped with `eventId` or `year` (ADR-132): an event's applications, or a year's when it has no event. With neither, every year. An unknown event is 404; a year matching several events is 409 EVENT_REQUIRED. Draft events are admin-only (ADR-128): for anyone but an active admin, a draft `eventId` is 404 like an unknown one, even with a `year` that disagrees, and the list leaves rows of draft events out.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: "Filter by status" }),
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: ApplicationsListResponseSchema } },
      description: "List of applications",
    },
    400: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Invalid scope" },
    401: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    429: rateLimit429(ApplicationErrorSchema),
  },
});

export const getApplicationRoute = createRoute({
  method: "get",
  path: "/applications/{id}",
  tags: ["Applications"],
  summary: "Get a single application",
  description: "Requires a member token; non-admins can only fetch their own application (others 404).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: { content: { "application/json": { schema: ApplicationSchema } }, description: "Application" },
    401: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Not found" },
  },
});
