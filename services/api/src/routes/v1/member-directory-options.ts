import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberDirectoryOptions } from "@playa-os/portal-data/members/directory-options";

import { ConflictError, ValidationError } from "../../lib/errors";
import {
  eventIdField,
  eventRequiredOrConflict409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const responseSchema = z.object({
  year: z.number().int(),
  eventId: eventIdField,
  myShelterId: z.string().nullable(),
  shiftTypes: z.array(z.object({ id: z.string(), name: z.string() })),
});
const errorSchema = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "get",
  path: "/members/me/directory-options",
  tags: ["Members"],
  summary: "Get member-safe campmate directory filter options",
  description:
    "Scoped by `eventId`, or by `year` when exactly one event matches it. With neither, the org's configured camp year is used, never the server clock (ADR-132).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: responseSchema } },
      description: "Directory options for the scope",
    },
    400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid or mismatched scope" },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: errorSchema } }, description: "Event not found" },
    409: eventRequiredOrConflict409(errorSchema, "No active camp year"),
    429: rateLimit429(errorSchema),
  },
});
export const memberDirectoryOptionsRouter = new OpenAPIHono();
memberDirectoryOptionsRouter.use("*", ...withApiKeyAndMember());
memberDirectoryOptionsRouter.openapi(
  route,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const { profileId } = requireMember(c);
    const params = c.req.valid("query");
    // With no scope param, a missing camp year stays the documented 409 rather than the
    // resolver's 400 (playa-0i3qp.11.4.9).
    let scope: Awaited<ReturnType<typeof resolveYearedEventScope>>;
    try {
      scope = await resolveYearedEventScope(orgId, params);
    } catch (error) {
      const unscoped = params.year === undefined && params.eventId === undefined;
      if (unscoped && error instanceof ValidationError) throw new ConflictError("No active camp year configured");
      throw error;
    }
    const eventId = scope.kind === "event" ? scope.event.id : null;
    const options = await getMemberDirectoryOptions(
      { orgId, profileId },
      eventId ? { year: scope.year, eventId } : { year: scope.year },
    );
    return c.json(responseSchema.parse({ ...options, eventId }), 200);
  },
  rejectInvalidScopeParams,
);
