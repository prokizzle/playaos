import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMeetingById, listMeetings, type MeetingScope } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { sendMeetingInvitations } from "@playa-os/portal-data/meetings";
import { cancelMeetingRsvp, MeetingRsvpNotParticipantError, setMeetingRsvp } from "@playa-os/portal-data/meetings/rsvp";
import { createMeeting, deactivateMeeting } from "@playa-os/portal-data/meetings/write";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  configuredCampYear,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveRequestEventScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { getMember, isActiveAdminMember, requireMember } from "../../middleware/member-auth";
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
    eventId: z
      .string()
      .uuid()
      .nullable()
      .openapi({ description: "Canonical event the meeting belongs to; null for an annual meeting" }),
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
    ...eventScopeBody,
  })
  .openapi("CreateMeetingBody");

const listRoute = createRoute({
  method: "get",
  path: "/meetings",
  tags: ["Meetings"],
  summary: "List meetings",
  description:
    "Returns active camp meetings with date options. Requires the meetings:read scope. Scope with `eventId` or `year` (ADR-132): an event lists its own meetings plus the legacy event-less meetings of the camp year it was migrated from, never another event's; a year with no event lists that year's event-less meetings; with neither, every active meeting in the organization. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      ...eventScopeQuery,
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: MeetingListResponseSchema } }, description: "List of meetings" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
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
    "Admin-only. Creates a meeting with date options. Requires meetings:write and a member token (PLA-1266). Scope with `eventId` or `year` (ADR-132): an event creates that event's meeting and invites its participants; a year with no event creates an annual meeting. With neither, the active camp year (409 when none). An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateMeetingBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: MeetingSchema } }, description: "Created meeting" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: {
      content: { "application/json": { schema: ErrorSchema.or(eventRequired409.content["application/json"].schema) } },
      description: "No active camp year, or the year matches more than one event",
    },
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
    403: eventReadOnlyOrForbidden403(ErrorSchema, "Forbidden"),
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Meeting not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const meetingsRouter = new OpenAPIHono();

const rsvpResponses = {
  200: { content: { "application/json": { schema: z.object({ ok: z.literal(true) }) } }, description: "Saved" },
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: eventReadOnlyOrForbidden403(
    ErrorSchema,
    "Insufficient scope, or the member does not take part in the meeting's event",
  ),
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
  const member = requireMember(c);
  const { id: meetingId } = c.req.valid("param");
  const { dateOptionId } = c.req.valid("json");
  let saved: boolean;
  try {
    saved = await setMeetingRsvp({
      db: dbAdmin,
      orgId,
      profileId: member.profileId,
      meetingId,
      dateOptionId,
      hideDrafts: !isActiveAdminMember(member),
    });
  } catch (error) {
    if (error instanceof MeetingRsvpNotParticipantError) throw new ForbiddenError(error.message);
    throw error;
  }
  if (!saved) throw new NotFoundError("Meeting date option", dateOptionId);
  return c.json({ ok: true as const }, 200);
});

meetingsRouter.openapi(cancelRsvpRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  const member = requireMember(c);
  const { id: meetingId } = c.req.valid("param");
  await cancelMeetingRsvp({
    db: dbAdmin,
    orgId,
    profileId: member.profileId,
    meetingId,
    hideDrafts: !isActiveAdminMember(member),
  });
  return c.json({ ok: true as const }, 200);
});

function serializeMeeting(row: NonNullable<Awaited<ReturnType<typeof getMeetingById>>>) {
  return {
    id: row.id,
    orgId: row.orgId,
    year: row.year,
    eventId: row.eventId ?? null,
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

meetingsRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "meetings:read");
    const { year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Neither param is the documented organization-wide read.
    const scope = year === undefined && !eventId ? undefined : await resolveRequestEventScope(orgId, { year, eventId });
    // The shared meeting rule (playa-0i3qp.11.22), the same one the portal pages use.
    const meetingScope: MeetingScope | undefined =
      scope === undefined
        ? undefined
        : scope.kind === "event"
          ? { kind: "event", eventId: scope.event.id }
          : { kind: "annual", year: scope.year };
    const rows = await listMeetings(orgId, { scope: meetingScope, limit: limit + 1, offset });
    const page = paginate(rows, limit, offset);
    return c.json({ data: page.data.map(serializeMeeting), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

meetingsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:read");
  const { id } = c.req.valid("param");
  // A draft event's meeting is admin-only (ADR-128): for anyone else it is the unknown id's 404.
  const member = getMember(c);
  const meeting = await getMeetingById(id, orgId, { hideDraftEvents: !(member && isActiveAdminMember(member)) });
  if (!meeting) throw new NotFoundError("Meeting", id);
  return c.json(serializeMeeting(meeting), 200);
});

meetingsRouter.openapi(
  createMeetingRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "meetings:write");
    const member = requireAdminMember(c);
    const { year, eventId, ...body } = c.req.valid("json");
    let scopeYear = year;
    if (scopeYear === undefined && !eventId) {
      // Unscoped creates keep their 409 when no camp year is active; never the server clock.
      const configured = await configuredCampYear(orgId);
      if (configured === null) {
        throw new ConflictError("No active camp year — set one in Bookkeeping before scheduling meetings");
      }
      scopeYear = configured;
    }
    const resolved = await resolveYearedEventScope(orgId, { year: scopeYear, eventId });
    const scope =
      resolved.kind === "event" ? { year: resolved.year, eventId: resolved.event.id } : { year: resolved.year };
    const result = await createMeeting({ db: dbAdmin, orgId, profileId: member.profileId, data: body, scope });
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
        eventId: meeting.eventId,
        title: meeting.title,
        description: meeting.description,
        isMandatory: meeting.isMandatory,
        targetGroup: body.targetGroup,
        dateOptions: meeting.meetingDateOptions,
      });
    }
    return c.json(serializeMeeting(meeting), 201);
  },
  rejectInvalidScopeParams,
);

meetingsRouter.openapi(deleteMeetingRoute, async (c) => {
  const { orgId } = requireApiScope(c, "meetings:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const result = await deactivateMeeting({ db: dbAdmin, orgId, meetingId: id });
  if (!result.ok) throw new NotFoundError("Meeting", id);
  return c.json({ id, deleted: true as const }, 200);
});
