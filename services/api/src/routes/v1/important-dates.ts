import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listImportantDates } from "@playa-os/db";

import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
} from "../../lib/event-scope";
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
    eventId: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .openapi({ description: "Canonical event the date belongs to; null for an annual camp date" }),
  })
  .openapi("ImportantDate");

const listRoute = createRoute({
  method: "get",
  path: "/important-dates",
  tags: ["Important Dates"],
  summary: "List important dates",
  description:
    "Visible camp dates (build/strike, dues, documents, events, …) for the org. Org-level read (PLA-1268). Scope with `eventId` or `year` (ADR-132): an event lists its own dates plus unlinked dates of the year its camp-year provenance names (the portal rule), never another event's; a year with no event lists that year's unlinked dates; with neither, every visible date. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { content: { "application/json": { schema: z.array(ImportantDateSchema) } }, description: "Important dates" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const importantDatesRouter = new OpenAPIHono();

importantDatesRouter.use("*", ...withApiKeyAndMember());

importantDatesRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "org:read");
    const { year, eventId } = c.req.valid("query");
    // Neither param is the documented organization-wide read.
    const scope = year === undefined && !eventId ? undefined : await resolveRequestEventScope(orgId, { year, eventId });
    const dates = await listImportantDates(
      orgId,
      scope === undefined
        ? undefined
        : scope.kind === "event"
          ? { kind: "event", eventId: scope.event.id }
          : { kind: "annual", year: scope.year },
    );
    return c.json(dates, 200);
  },
  rejectInvalidScopeParams,
);
