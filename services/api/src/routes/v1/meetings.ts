import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMeetingById, listMeetings } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  cancelMeetingRsvp,
  createMeeting,
  deactivateMeeting,
  sendMeetingInvitations,
  setMeetingRsvp,
} from "@playa-os/portal-data/meetings";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const MeetingRsvpSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    user: z.object({ id: z.string(), name: z.string().nullable() }).nullable(),
  })
  .openapi("MeetingRsvp");

const MeetingDateOptionSchema = z
  .object({
    id: z.string(),
    startsAt: z.string(),
    endsAt: z.string().nullable(),
    location: z.string().nullable(),
    rsvps: z.array(MeetingRsvpSchema),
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
    createdAt: z.string(),
    dateOptions: z.array(MeetingDateOptionSchema),
  })
  .openapi("Meeting");

const MeetingListResponseSchema = paginatedResponse(MeetingSchema, "MeetingListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("MeetingError");

const meetingIdParam = z.object({ id: z.string().uuid().openapi({ description: "Meeting ID (uuid)" }) });

const CreateMeetingBodySchema = z
  .object({
    title: z.string().min(1),
    notifyMembers: z.boolean().optional(),
    description: z.string().optional().nullable(),
    isMandatory: z.boolean(),
    targetGroup: z.enum(["all_members", "admins", "virgin_burners"]),
    dateOptions: z.array(
      z.object({
        startsAt: z.string(),
        endsAt: z.string().optional().nullable(),
        location: z.string().optional().nullable(),
      }),
    ),
  })
  .openapi("CreateMeetingBody");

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

const createMeetingRoute = createRoute({
  method: "post",
  path: "/meetings",
  tags: ["Meetings"],
  summary: "Create a meeting",
  description:
    "Admin-only. Creates a meeting with date options; the camp year comes from the active camp year. Requires meetings:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateMeetingBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: MeetingSchema } }, description: "Created meeting" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "No active camp year" },
    429: rateLimit429(ErrorSchema),
  },
});

const deleteMeetingRoute = createRoute({
  method: "delete",
  path: "/meetings/{id}",
  tags: ["Meetings"],
  summary: "Archive a meeting",
  description: "Admin-only soft-delete (is_active = false). Requires meetings:write and a member token (PLA-1266).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: meetingIdParam },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.boolean() }) } },
      description: "Archived",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Meeting not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const meetingsRouter = new OpenAPIHono();

const rsvpResponses = {
  200: { content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } }, description: "Saved" },
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Meeting date option not found" },
  429: rateLimit429(ErrorSchema),
};

const rsvpRoute = createRoute({
  method: "put",
  path: "/meetings/{id}/rsvp",
  tags: ["Meetings"],
  summary: "Choose the acting member's meeting date",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: meetingIdParam,
    body: {
      content: { "application/json": { schema: z.object({ dateOptionId: z.string().uuid() }) } },
      required: true,
    },
  },
  responses: rsvpResponses,
});

const cancelRsvpRoute = createRoute({
  method: "delete",
  path: "/meetings/{id}/rsvp",
  tags: ["Meetings"],
  summary: "Cancel the acting member's meeting response",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: meetingIdParam },
  responses: rsvpResponses,
});

// Org-level reads are camp-visible (ADR-086); the write routes require an admin
// member token, so the router installs the member-aware middleware (PLA-1266).
meetingsRouter.use("*", ...withApiKeyAndMember());

meetingsRouter.openapi(rsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  const { profileId } = requireMember(c);
  const { id: meetingId } = c.req.valid("param");
  const { dateOptionId } = c.req.valid("json");
  if (!(await setMeetingRsvp({ db: dbAdmin, orgId, profileId, meetingId, dateOptionId }))) {
    throw new NotFoundError("Meeting date option", dateOptionId);
  }
  return c.json({ ok: true as const }, 200);
});

meetingsRouter.openapi(cancelRsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  const { profileId } = requireMember(c);
  const { id: meetingId } = c.req.valid("param");
  await cancelMeetingRsvp({ db: dbAdmin, orgId, profileId, meetingId });
  return c.json({ ok: true as const }, 200);
});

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
    createdAt: row.createdAt,
    dateOptions: row.meetingDateOptions.map((option) => ({
      id: option.id,
      startsAt: option.startsAt,
      endsAt: option.endsAt,
      location: option.location,
      rsvps: option.meetingRsvps.map((rsvp) => ({
        id: rsvp.id,
        userId: rsvp.userId,
        user: rsvp.profile ? { id: rsvp.profile.id, name: rsvp.profile.name } : null,
      })),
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

meetingsRouter.openapi(createMeetingRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  const member = requireAdminMember(c);
  const body = c.req.valid("json");
  const result = await createMeeting({ db: dbAdmin, orgId, profileId: member.profileId, data: body });
  if (!result.ok) {
    if (result.code === "conflict") throw new ConflictError(result.error);
    throw new ValidationError(result.error);
  }
  const meeting = await getMeetingById(result.value.id, orgId);
  if (!meeting) throw new NotFoundError("Meeting", result.value.id);
  if (body.notifyMembers) {
    await sendMeetingInvitations(orgId, {
      id: meeting.id,
      year: meeting.year,
      title: meeting.title,
      description: meeting.description,
      isMandatory: meeting.isMandatory,
      targetGroup: body.targetGroup,
      dateOptions: meeting.meetingDateOptions,
    });
  }
  return c.json(serializeMeeting(meeting), 201);
});

meetingsRouter.openapi(deleteMeetingRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const result = await deactivateMeeting({ db: dbAdmin, orgId, meetingId: id });
  if (!result.ok) throw new NotFoundError("Meeting", id);
  return c.json({ id, deleted: true as const }, 200);
});
