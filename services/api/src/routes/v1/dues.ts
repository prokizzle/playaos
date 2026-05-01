import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getDuesStatus } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

const DuesStatusSchema = z
  .object({
    userId: z.string().nullable(),
    year: z.number().nullable(),
    paymentStatus: z.string().nullable(),
    amountOwed: z.string().nullable(),
    amountPaid: z.string().nullable(),
    balance: z.string().nullable(),
  })
  .openapi("DuesStatus");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("DuesError");

const listRoute = createRoute({
  method: "get",
  path: "/dues",
  tags: ["Dues"],
  summary: "List dues payment status",
  description: "Returns per-member, per-year dues rows with owed/paid/balance amounts.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(DuesStatusSchema) } },
      description: "Dues status rows",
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

export const duesRouter = new OpenAPIHono();

duesRouter.use("*", ...withApiKey());

duesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  const { userId, year } = c.req.valid("query");
  const rows = await getDuesStatus(orgId, { userId, year });
  return c.json(rows, 200);
});
