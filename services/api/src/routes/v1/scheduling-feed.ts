import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { getInterviewCalendarFeed } from "@playa-os/portal-data/scheduling/calendar-feed";
import { SettingsError } from "@playa-os/portal-data/settings/admin";

import { ConflictError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const row = z.object({
  id: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  candidateName: z.string(),
  candidateEmail: z.string(),
  candidateTimezone: z.string(),
  applicationId: z.string(),
  interviewerName: z.string().nullable(),
});
const route = createRoute({
  method: "get",
  path: "/scheduling/feed/{interviewerId}",
  tags: ["Scheduling"],
  summary: "Read a calendar subscription using its opaque admin feed token",
  description:
    "Scope with `eventId` or `year` (ADR-132): an event's feed lists its applicants' confirmed interviews; a year with no event lists that calendar year's interviews. With neither, the active camp year (409 when none). The token is checked first. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ interviewerId: z.union([z.string().uuid(), z.literal("all")]) }),
    query: z.object({ token: z.string().uuid(), ...eventScopeQuery }),
  },
  responses: {
    200: { description: "Calendar bookings", content: { "application/json": { schema: z.array(row) } } },
    400: rejected,
    401: rejected,
    403: rejected,
    404: { description: "Event not found", content: { "application/json": { schema: error } } },
    409: {
      description: "No active camp year, or the year matches more than one event",
      content: { "application/json": { schema: error.or(eventRequired409.content["application/json"].schema) } },
    },
    429: rateLimit429(error),
  },
});
export const schedulingFeedRouter = new OpenAPIHono();
schedulingFeedRouter.use("*", ...withApiKey());
schedulingFeedRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    const { token, year, eventId } = c.req.valid("query");
    // Runs after the token check. An unscoped feed uses the active camp year (409 when none) and
    // resolves it like any year, so two events in that year never share one feed.
    const resolveScope = async () => {
      let scopeYear = year;
      if (scopeYear === undefined && !eventId) {
        const active = await getActiveYear(orgId);
        if (!active) throw new ConflictError("No active camp year");
        scopeYear = active.year;
      }
      const scope = await resolveYearedEventScope(orgId, { year: scopeYear, eventId });
      return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
    };
    let rows: Awaited<ReturnType<typeof getInterviewCalendarFeed>>;
    try {
      rows = await getInterviewCalendarFeed(orgId, token, c.req.valid("param").interviewerId, resolveScope);
    } catch (cause) {
      if (cause instanceof SettingsError && cause.code === "conflict") throw new ConflictError(cause.message);
      throw cause;
    }
    if (rows === null) return c.json({ error: "Invalid calendar subscription", code: "UNAUTHORIZED" }, 401);
    c.header("Cache-Control", "no-store");
    return c.json(rows, 200);
  },
  rejectInvalidScopeParams,
);
