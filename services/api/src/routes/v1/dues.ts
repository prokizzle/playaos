import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getDuesStatus } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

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

const DuesListResponseSchema = paginatedResponse(DuesStatusSchema, "DuesListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("DuesError");

const listRoute = createRoute({
  method: "get",
  path: "/dues",
  tags: ["Dues"],
  summary: "List dues payment status",
  description:
    "Returns per-member, per-year dues rows with owed/paid/balance amounts. Requires a member token; members see only their own rows, admins may filter by any member or none.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
      paymentStatus: z
        .enum(["unpaid", "partial", "paid"])
        .optional()
        .openapi({ description: "Filter by computed payment status" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: DuesListResponseSchema } },
      description: "Dues status rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const duesRouter = new OpenAPIHono();

duesRouter.use("*", ...withApiKeyAndMember());

duesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  const { userId, year, paymentStatus, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): a non-admin caller is pinned to their own profile id.
  const rows = await getDuesStatus(orgId, {
    userId: scopeToMember(c, userId),
    year,
    paymentStatus,
    limit: limit + 1,
    offset,
  });
  return c.json(paginate(rows, limit, offset), 200);
});
