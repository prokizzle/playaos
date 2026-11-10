import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  dateOperationSchema,
  listAdminImportantDates,
  updateAdminImportantDates,
} from "@playa-os/portal-data/settings/important-dates-admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import {
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const errors = { 400: rejected, 401: rejected, 403: rejected, 404: rejected, 409: rejected, 429: rateLimit429(error) };
const row = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  date: z.string(),
  endDate: z.string().nullable(),
  category: z.string().nullable(),
  notifyDaysBefore: z.array(z.number()).nullable(),
  isSystem: z.boolean().nullable(),
  slug: z.string().nullable(),
  eventId: z.string().uuid().nullable().optional(),
});
const get = createRoute({
  method: "get",
  path: "/admin/important-dates",
  tags: ["Important dates"],
  summary: "Read camp dates for an event or year, including system and reminder metadata",
  description:
    "Scope with `eventId` or `year` (ADR-132): an event lists its own dates plus the year's unscoped (annual and system) dates, never another event's; a year with no event lists that year's dates. With neither, the active camp year (409 when none). An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: { description: "Dates", content: { "application/json": { schema: z.array(row) } } },
    ...errors,
    409: {
      description: "No active camp year, or the year matches more than one event",
      content: { "application/json": { schema: error.or(eventRequired409.content["application/json"].schema) } },
    },
  },
});
const post = createRoute({
  method: "post",
  path: "/admin/important-dates",
  tags: ["Important dates"],
  summary: "Create, edit, or delete a custom camp date",
  description:
    "A create may send `eventId` to attach the date to that event (ADR-132); an event outside the organization is 404, and an archived event is 403 EVENT_READ_ONLY (ADR-128). Without it the date is an annual camp date. An update or delete of a date that belongs to an archived event is also 403 EVENT_READ_ONLY.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: dateOperationSchema } } } },
  responses: {
    200: { description: "Saved", content: { "application/json": { schema: z.object({ success: z.literal(true) }) } } },
    ...errors,
    403: eventReadOnlyOrForbidden403(error, "Request rejected"),
  },
});
function reject(error: unknown): never {
  if (error instanceof SettingsError) {
    if (error.code === "not_found") throw new NotFoundError(error.message);
    throw new ConflictError(error.message);
  }
  throw error;
}
export const importantDatesAdminRouter = new OpenAPIHono();
importantDatesAdminRouter.use("*", ...withApiKeyAndMember());
importantDatesAdminRouter.openapi(
  get,
  async (c) => {
    const { orgId } = requireApiScope(c, "org:read");
    requireAdminMember(c);
    const { year, eventId } = c.req.valid("query");
    let scopeYear = year;
    if (scopeYear === undefined && !eventId) {
      // Unscoped reads use the active camp year (409 when none), then resolve it like any year.
      const active = await getActiveYear(orgId);
      if (!active) throw new ConflictError("No active camp year");
      scopeYear = active.year;
    }
    const resolved = await resolveYearedEventScope(orgId, { year: scopeYear, eventId });
    const scope =
      resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
    try {
      return c.json(await listAdminImportantDates(orgId, scope), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
importantDatesAdminRouter.openapi(
  post,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    requireAdminMember(c);
    const operation = c.req.valid("json");
    // A date may only join an event the organization owns (404 otherwise) that is not archived (403).
    if (operation.action === "create" && operation.eventId)
      await resolveRequestEventScope(orgId, { eventId: operation.eventId }, { access: "write" });
    try {
      return c.json(await updateAdminImportantDates(orgId, operation), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
