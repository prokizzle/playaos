import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listImportantDates } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ImportantDatesError");

export const ImportantDateSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    slug: z.string().nullable(),
    description: z.string().nullable(),
    date: z.string(),
    endDate: z.string().nullable(),
    category: z.string().nullable(),
    year: z.number().int(),
  })
  .openapi("ImportantDate");

const listRoute = createRoute({
  method: "get",
  path: "/important-dates",
  tags: ["Important Dates"],
  summary: "List important dates",
  description:
    "Visible camp dates (build/strike, dues, documents, events, …) for the org, optionally filtered by year. Org-level read (PLA-1268).",
  security: [{ apiKey: [] }],
  request: { query: z.object({ year: z.coerce.number().int().optional() }) },
  responses: {
    200: { content: { "application/json": { schema: z.array(ImportantDateSchema) } }, description: "Important dates" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const importantDatesRouter = new OpenAPIHono();

importantDatesRouter.use("*", ...withApiKeyAndMember());

importantDatesRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "org:read");
  const { year } = c.req.valid("query");
  const dates = await listImportantDates(orgId, year);
  return c.json(dates, 200);
});
