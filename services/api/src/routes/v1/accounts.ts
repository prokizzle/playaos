import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { normalizeAdminRoles } from "@playa-os/auth";
import { bulkInviteByEmail, listAccounts } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

const AccountSchema = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string().nullable(),
    firstName: z.string(),
    lastName: z.string(),
    role: z.string().nullable(),
    adminRoles: z.array(z.string()).nullable(),
    isDeveloper: z.boolean().nullable(),
    status: z.string().nullable(),
    invitedAt: z.string().nullable(),
    createdAt: z.string().nullable(),
  })
  .openapi("Account");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("AccountsError");

const rateLimit429 = {
  content: { "application/json": { schema: ErrorSchema } },
  description:
    "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
} as const;

const listRoute = createRoute({
  method: "get",
  path: "/accounts",
  tags: ["Accounts"],
  summary: "List member accounts",
  description: "Consolidated account-management view: each member's role and admin sub-roles. Paginated.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(100)
        .default(50)
        .openapi({ description: "Max accounts to return (default 50, max 100)" }),
      offset: z.coerce.number().int().min(0).default(0).openapi({ description: "Number of accounts to skip" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(AccountSchema) } }, description: "List of accounts" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429,
  },
});

const BulkInviteResultSchema = z
  .object({
    email: z.string(),
    status: z.enum(["invited", "already_member", "not_invitable", "error"]),
    error: z.string().optional(),
  })
  .openapi("BulkInviteResult");

const bulkInviteRoute = createRoute({
  method: "post",
  path: "/accounts/bulk-invite",
  tags: ["Accounts"],
  summary: "Bulk invite members by email",
  description:
    "Marks existing org members as invited (the welcome email is dispatched by a third-party service). Returns a per-email result.",
  security: [{ apiKey: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            emails: z
              .array(z.string().email())
              .min(1)
              .max(500)
              .openapi({ description: "Member email addresses to invite (1–500)" }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(BulkInviteResultSchema) } },
      description: "Per-email invite results",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429,
  },
});

export const accountsRouter = new OpenAPIHono();

accountsRouter.use("*", ...withApiKey());

accountsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { limit, offset } = c.req.valid("query");
  const rows = await listAccounts(orgId, { limit, offset });
  return c.json(
    rows.map((a) => ({
      id: a.id,
      email: a.email,
      name: a.name,
      firstName: a.firstName,
      lastName: a.lastName,
      role: a.role,
      adminRoles: normalizeAdminRoles(a.adminRoles),
      isDeveloper: a.isDeveloper,
      status: a.status,
      invitedAt: a.invitedAt,
      createdAt: a.createdAt,
    })),
    200,
  );
});

accountsRouter.openapi(bulkInviteRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { emails } = c.req.valid("json");
  const results = await bulkInviteByEmail(orgId, emails);
  return c.json(results, 200);
});
