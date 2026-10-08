import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getInterviewCalendarFeed } from "@playa-os/portal-data/scheduling/calendar-feed";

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
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ interviewerId: z.union([z.string().uuid(), z.literal("all")]) }),
    query: z.object({ token: z.string().uuid() }),
  },
  responses: {
    200: { description: "Calendar bookings", content: { "application/json": { schema: z.array(row) } } },
    400: rejected,
    401: rejected,
    403: rejected,
    429: rateLimit429(error),
  },
});
export const schedulingFeedRouter = new OpenAPIHono();
schedulingFeedRouter.use("*", ...withApiKey());
schedulingFeedRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const rows = await getInterviewCalendarFeed(orgId, c.req.valid("query").token, c.req.valid("param").interviewerId);
  if (rows === null) return c.json({ error: "Invalid calendar subscription", code: "UNAUTHORIZED" }, 401);
  c.header("Cache-Control", "no-store");
  return c.json(rows, 200);
});
