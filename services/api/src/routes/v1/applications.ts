import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getApplicationById, listApplications } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

const APPLICATION_STATUSES = [
  "draft",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
  "spam",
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
    email: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    submittedAt: z.string().nullable(),
    whyJoin: z.string().nullable(),
    howHeard: z.string().nullable(),
    shelterType: z.string().nullable(),
    burningManBefore: z.boolean().nullable(),
    customFields: z.object({}).passthrough().nullable(),
  })
  .openapi("Application");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ApplicationError");

function mapApplication(app: {
  id: string;
  userId: string;
  orgId: string;
  status: string | null;
  year: number;
  createdAt: string | null;
  updatedAt: string | null;
  email?: string | null;
  firstName?: string | null;
  submittedAt?: string | null;
  whyJoin?: string | null;
  howHeard?: string | null;
  shelterType?: string | null;
  burningManBefore?: boolean | null;
  customFields?: unknown;
  profile_userId?: { id: string; name: string | null; email: string | null; phone: string | null } | null;
}) {
  const name = app.profile_userId?.name ?? null;
  return {
    id: app.id,
    userId: app.userId,
    orgId: app.orgId,
    status: app.status,
    year: app.year,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
    email: app.profile_userId?.email ?? app.email ?? null,
    firstName: app.firstName ?? name?.split(" ")[0] ?? null,
    lastName: name ? name.split(" ").slice(1).join(" ") || null : null,
    submittedAt: app.submittedAt ?? null,
    whyJoin: app.whyJoin ?? null,
    howHeard: app.howHeard ?? null,
    shelterType: app.shelterType ?? null,
    burningManBefore: app.burningManBefore ?? null,
    customFields: (app.customFields as Record<string, unknown> | null) ?? null,
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/applications",
  tags: ["Applications"],
  summary: "List camp applications",
  description: "List applications with optional status and year filters. Includes profile info and custom fields.",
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

const getRoute = createRoute({
  method: "get",
  path: "/applications/:id",
  tags: ["Applications"],
  summary: "Get a single application",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: { content: { "application/json": { schema: ApplicationSchema } }, description: "Application" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
  },
});

export const applicationsRouter = new OpenAPIHono();

applicationsRouter.use("*", ...withApiKey());

applicationsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { status, year } = c.req.valid("query");
  const apps = await listApplications(orgId, { status, year });
  return c.json(apps.map(mapApplication), 200);
});

applicationsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { id } = c.req.valid("param");
  const app = await getApplicationById(id, orgId);
  if (!app) {
    return c.json({ error: "Application not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(mapApplication(app), 200);
});
