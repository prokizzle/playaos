import { createRoute, z } from "@hono/zod-openapi";

import { paginatedResponse, paginationQuery } from "../../lib/cursor";
import { APPLICATION_STATUSES, ApplicationErrorSchema, ApplicationSchema } from "./applications-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const ApplicationsListResponseSchema = paginatedResponse(ApplicationSchema, "ApplicationsListResponse");

export const listApplicationsRoute = createRoute({
  method: "get",
  path: "/applications",
  tags: ["Applications"],
  summary: "List camp applications",
  description:
    "List applications with optional status and year filters. Includes profile info and custom fields. Requires a member token; applicants and members see only their own application, admins the whole camp.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: "Filter by status" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year (e.g. 2025)" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: ApplicationsListResponseSchema } },
      description: "List of applications",
    },
    401: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ApplicationErrorSchema } }, description: "Insufficient scope" },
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
