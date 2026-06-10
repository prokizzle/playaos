import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listContacts } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

const ContactSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    email: z.string(),
    phone: z.string().nullable(),
    role: z.string().nullable(),
    status: z.string().nullable(),
  })
  .openapi("Contact");

const ErrorSchema = z
  .object({
    error: z.string(),
    code: z.string(),
  })
  .openapi("ContactsError");

const listRoute = createRoute({
  method: "get",
  path: "/contacts",
  tags: ["Contacts"],
  summary: "List member contacts",
  description:
    "Filterable, sortable member contact directory. Backed by the members (profiles) table — there is no separate contacts table.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      role: z
        .enum(["member", "admin", "applicant", "super_admin"])
        .optional()
        .openapi({ description: "Filter by role" }),
      status: z.string().optional().openapi({ description: "Filter by status" }),
      search: z.string().optional().openapi({ description: "Free-text match against name or email" }),
      sort: z
        .enum(["name", "email"])
        .optional()
        .default("name")
        .openapi({ description: "Sort order (defaults to name)" }),
      limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ description: "Max rows (default 50)" }),
      offset: z.coerce.number().int().min(0).default(0).openapi({ description: "Rows to skip (default 0)" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(ContactSchema) } },
      description: "List of contacts",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid request" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

export const contactsRouter = new OpenAPIHono();

contactsRouter.use("*", ...withApiKey());

contactsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { role, status, search, sort, limit, offset } = c.req.valid("query");
  const contacts = await listContacts(orgId, { role, status, search, limit, offset }, sort);
  return c.json(contacts, 200);
});
