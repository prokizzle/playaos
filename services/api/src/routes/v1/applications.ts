import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listApplications } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

const APPLICATION_STATUSES = [
  "draft",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
] as const;

const ApplicationSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    orgId: z.string(),
    status: z.string().nullable(),
    year: z.number().int(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .openapi("Application");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationError");

const listRoute = createRoute({
  method: "get",
  path: "/applications",
  tags: ["Applications"],
  summary: "List camp applications",
  description: "List applications with optional status and year filters.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      status: z.enum(APPLICATION_STATUSES).optional().openapi({ description: "Filter by status" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year (e.g. 2025)" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(ApplicationSchema) } },
      description: "List of applications",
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

export const applicationsRouter = new OpenAPIHono();

applicationsRouter.use("*", ...withApiKey());

applicationsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { status, year } = c.req.valid("query");
  const apps = await listApplications(orgId, { status, year });
  return c.json(
    apps.map((app) => ({
      id: app.id,
      userId: app.userId,
      orgId: app.orgId,
      status: app.status,
      year: app.year,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    })),
    200,
  );
});
