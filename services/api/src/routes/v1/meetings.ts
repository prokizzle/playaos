import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMeetingById, listMeetings } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const MeetingDateOptionSchema = z
  .object({
    id: z.string(),
    startsAt: z.string(),
    endsAt: z.string().nullable(),
    location: z.string().nullable(),
  })
  .openapi("MeetingDateOption");

const MeetingSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    year: z.number().int(),
    title: z.string(),
    description: z.string().nullable(),
    isMandatory: z.boolean(),
    targetGroup: z.string(),
    isActive: z.boolean(),
    dateOptions: z.array(MeetingDateOptionSchema),
  })
  .openapi("Meeting");

const MeetingListResponseSchema = paginatedResponse(MeetingSchema, "MeetingListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("MeetingError");

const meetingIdParam = z.object({ id: z.string().uuid().openapi({ description: "Meeting ID (uuid)" }) });

const listRoute = createRoute({
  method: "get",
  path: "/meetings",
  tags: ["Meetings"],
  summary: "List meetings",
  description: "Returns active camp meetings with date options. Requires the meetings:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: MeetingListResponseSchema } }, description: "List of meetings" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/meetings/{id}",
  tags: ["Meetings"],
  summary: "Get a meeting",
  description: "Requires the meetings:read scope.",
  security: [{ apiKey: [] }],
  request: { params: meetingIdParam },
  responses: {
    200: { content: { "application/json": { schema: MeetingSchema } }, description: "Meeting" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Meeting not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const meetingsRouter = new OpenAPIHono();

// Org-level (ADR-086): meetings are camp-visible — no member token.
meetingsRouter.use("*", ...withApiKey());

function serializeMeeting(row: NonNullable<Awaited<ReturnType<typeof getMeetingById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    year: row.year,
    title: row.title,
    description: row.description,
    isMandatory: row.isMandatory,
    targetGroup: row.targetGroup,
    isActive: row.isActive,
    dateOptions: row.meetingDateOptions.map((option) => ({
      id: option.id,
      startsAt: option.startsAt,
      endsAt: option.endsAt,
      location: option.location,
    })),
  };
}

meetingsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:read");
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listMeetings(orgId, { year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data.map(serializeMeeting), nextCursor: page.nextCursor }, 200);
});

meetingsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:read");
  const { id } = c.req.valid("param");
  const meeting = await getMeetingById(id, orgId);
  if (!meeting) throw new NotFoundError("Meeting", id);
  return c.json(serializeMeeting(meeting), 200);
});
