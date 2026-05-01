import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listShifts } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

const ShiftSignupSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    status: z.string().nullable(),
    role: z.string().nullable(),
  })
  .openapi("ShiftSignup");

const ShiftTypeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
  })
  .openapi("ShiftType");

const ShiftSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    shiftDate: z.string(),
    year: z.number().int(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    maxSlots: z.number().nullable(),
    isPublished: z.boolean().nullable(),
    shiftType: ShiftTypeSchema.nullable(),
    shiftSignups: z.array(ShiftSignupSchema),
  })
  .openapi("Shift");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ShiftError");

const listRoute = createRoute({
  method: "get",
  path: "/shifts",
  tags: ["Shifts"],
  summary: "List shifts",
  description: "Returns shifts with their type and signup list.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by year" }),
      fromDate: z.string().optional().openapi({ description: "Filter from date (YYYY-MM-DD)" }),
      toDate: z.string().optional().openapi({ description: "Filter to date (YYYY-MM-DD)" }),
      publishedOnly: z.coerce.boolean().optional().openapi({ description: "Only return published shifts" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(ShiftSchema) } },
      description: "List of shifts",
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

export const shiftsRouter = new OpenAPIHono();

shiftsRouter.use("*", ...withApiKey());

shiftsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "shifts:read");
  const { year, fromDate, toDate, publishedOnly } = c.req.valid("query");
  const rows = await listShifts(orgId, { year, fromDate, toDate, publishedOnly });
  return c.json(
    rows.map((row) => ({
      id: row.id,
      orgId: row.orgId,
      shiftDate: row.shiftDate,
      year: row.year,
      startTime: row.startTime,
      endTime: row.endTime,
      maxSlots: row.maxSlots,
      isPublished: row.isPublished,
      shiftType: row.shiftType,
      shiftSignups: row.shiftSignups,
    })),
    200,
  );
});
