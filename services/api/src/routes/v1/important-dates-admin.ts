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
    "Scope with `eventId` or `year` (ADR-132): an event lists its own dates plus unlinked dates of the year its camp-year provenance names (the portal rule), never another event's; a year with no event lists that year's dates. With neither, the active camp year (409 when none). An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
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
    "A create may send `eventId` to attach the date to that event (ADR-132); an event outside the organization is 404, and an archived event is 403 EVENT_READ_ONLY (ADR-128). Without it the date joins the one event its year resolves to, as a year-only request would (409 EVENT_REQUIRED when several match, 403 EVENT_READ_ONLY when it is archived), and is an annual camp date only when its year has no event. An update or delete of a date that belongs to an archived event is also 403 EVENT_READ_ONLY.",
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
type CreateOperation = Extract<z.infer<typeof dateOperationSchema>, { action: "create" }>;

/**
 * The event a created date joins (ADR-132, playa-0i3qp.11.19). An explicit `eventId` must be an
 * event the organization owns (404) that is not archived (403). Without one, the date's year
 * resolves like a year-only request, the rule the portal create follows: the year's one event,
 * 409 EVENT_REQUIRED when several match, 403 when it is archived, and an annual date only when
 * the year has no event. A date in an event year is never stored unlinked.
 */
async function withCreateEvent(orgId: string, operation: CreateOperation): Promise<CreateOperation> {
  const scope = await resolveRequestEventScope(
    orgId,
    operation.eventId ? { eventId: operation.eventId } : { year: Number(operation.input.date.slice(0, 4)) },
    { access: "write" },
  );
  return scope.kind === "event" ? { ...operation, eventId: scope.event.id } : operation;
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
    const requested = c.req.valid("json");
    const operation = requested.action === "create" ? await withCreateEvent(orgId, requested) : requested;
    try {
      return c.json(await updateAdminImportantDates(orgId, operation), 200);
    } catch (error) {
      return reject(error);
    }
  },
  rejectInvalidScopeParams,
);
