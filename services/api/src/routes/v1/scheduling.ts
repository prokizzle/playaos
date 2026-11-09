import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { getInterviewerAvailability, setInterviewerAvailability } from "@playa-os/portal-data/scheduling/availability";
import { getAdminBooking } from "@playa-os/portal-data/scheduling/booking-lookup";
import {
  disconnectCalendar,
  getCalendarStatus,
  listInterviewerCalendars,
  selectCalendar,
} from "@playa-os/portal-data/scheduling/oauth";
import { createBookingToken, getBookingToken } from "@playa-os/portal-data/scheduling/tokens";

import { withWritableApplicationEvent } from "../../lib/application-event-writable";
import { ApiError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isEventReadOnlyError } from "../../middleware/event-read-only";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("SchedulingError");

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  429: rateLimit429(ErrorSchema),
};

const availabilityWindowSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});

const getAvailabilityRoute = createRoute({
  method: "get",
  path: "/scheduling/availability/{userId}",
  tags: ["Scheduling"],
  summary: "Get interviewer availability",
  description: "Admin-only. Requires applications:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ userId: z.string().uuid() }) },
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ windows: z.array(availabilityWindowSchema) }) },
      },
      description: "Windows",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Interviewer not found" },
    ...authResponses,
  },
});

const setAvailabilityRoute = createRoute({
  method: "put",
  path: "/scheduling/availability/{userId}",
  tags: ["Scheduling"],
  summary: "Set interviewer availability",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ userId: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ windows: z.array(availabilityWindowSchema) }).openapi("SetAvailabilityBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        // Matches portal-data write receipt + legacy embed alias shape (`{ windows: { count } }`).
        "application/json": { schema: z.unknown() },
      },
      description: "Updated",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Interviewer not found" },
    ...authResponses,
  },
});

const calendarStatusRoute = createRoute({
  method: "get",
  path: "/scheduling/calendar/{interviewerId}/status",
  tags: ["Scheduling"],
  summary: "Get calendar connection status",
  description: "Admin-only. Requires applications:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ interviewerId: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Status" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const listCalendarsRoute = createRoute({
  method: "get",
  path: "/scheduling/calendar/{interviewerId}/calendars",
  tags: ["Scheduling"],
  summary: "List interviewer Google calendars",
  description: "Admin-only. Requires applications:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ interviewerId: z.string().uuid() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ calendars: z.unknown() }) } },
      description: "Calendars",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Not connected" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const selectCalendarRoute = createRoute({
  method: "put",
  path: "/scheduling/calendar/{interviewerId}/select",
  tags: ["Scheduling"],
  summary: "Select a Google calendar",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ interviewerId: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z
            .object({ calendarId: z.string().min(1), calendarName: z.string().optional() })
            .openapi("SelectCalendarBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Selected" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const disconnectCalendarRoute = createRoute({
  method: "post",
  path: "/scheduling/calendar/{interviewerId}/disconnect",
  tags: ["Scheduling"],
  summary: "Disconnect Google calendar",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ interviewerId: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Disconnected" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const createTokenRoute = createRoute({
  method: "post",
  path: "/booking-tokens",
  tags: ["Scheduling"],
  summary: "Create a booking token",
  description: "Admin-only. Requires applications:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z
            .object({
              applicationId: z.string().uuid(),
              bookingLinkId: z.string().uuid(),
              expiresAt: z.string().datetime().optional(),
            })
            .openapi("CreateBookingTokenBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.unknown() } }, description: "Created" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const getTokenRoute = createRoute({
  method: "get",
  path: "/booking-tokens/{applicationId}",
  tags: ["Scheduling"],
  summary: "Get booking token for an application",
  description: "Admin-only. Requires applications:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ applicationId: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Token" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

export const schedulingRouter = new OpenAPIHono();

schedulingRouter.use("*", ...withApiKeyAndMember());

schedulingRouter.openapi(getAvailabilityRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const interviewerId = c.req.valid("param").userId;
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    columns: { id: true },
    where: (t, { and, eq }) => and(eq(t.id, interviewerId), eq(t.orgId, orgId)),
  });
  if (!interviewer) throw new NotFoundError("Interviewer", interviewerId);
  const windows = await getInterviewerAvailability(dbAdmin, orgId, interviewerId);
  return c.json({ windows }, 200);
});

schedulingRouter.openapi(setAvailabilityRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  const interviewerId = c.req.valid("param").userId;
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    columns: { id: true },
    where: (t, { and, eq }) => and(eq(t.id, interviewerId), eq(t.orgId, orgId)),
  });
  if (!interviewer) throw new NotFoundError("Interviewer", interviewerId);
  const result = await setInterviewerAvailability(dbAdmin, orgId, interviewerId, c.req.valid("json"));
  // Same envelope as embed/admin (windows = { count }) for api-client parity.
  return c.json({ windows: result }, 200);
});

schedulingRouter.openapi(calendarStatusRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  try {
    return c.json(await getCalendarStatus(dbAdmin, orgId, c.req.valid("param").interviewerId), 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to get status";
    if (message.includes("not found")) throw new NotFoundError("Interviewer");
    throw new ApiError(message, "UNKNOWN", 500);
  }
});

schedulingRouter.openapi(listCalendarsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const interviewerId = c.req.valid("param").interviewerId;
  try {
    const interviewer = await dbAdmin.query.interviewers.findFirst({
      columns: { userId: true },
      where: (t, { and, eq }) => and(eq(t.id, interviewerId), eq(t.orgId, orgId)),
    });
    if (!interviewer) throw new NotFoundError("Interviewer");
    const calendars = await listInterviewerCalendars(interviewer.userId);
    return c.json({ calendars }, 200);
  } catch (err) {
    if (err instanceof NotFoundError) throw err;
    const message = err instanceof Error ? err.message : "Failed to list calendars";
    if (message.includes("NOT_CONNECTED")) throw new ValidationError(message);
    throw new ApiError(message, "UNKNOWN", 500);
  }
});

schedulingRouter.openapi(selectCalendarRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  const body = c.req.valid("json");
  try {
    const result = await selectCalendar(dbAdmin, orgId, {
      interviewerId: c.req.valid("param").interviewerId,
      calendarId: body.calendarId,
      calendarName: body.calendarName,
    });
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to select calendar";
    if (message.includes("not found")) throw new NotFoundError("Interviewer");
    throw new ApiError(message, "UNKNOWN", 500);
  }
});

schedulingRouter.openapi(disconnectCalendarRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  try {
    return c.json(await disconnectCalendar(dbAdmin, orgId, c.req.valid("param").interviewerId), 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to disconnect";
    if (message.includes("not found")) throw new NotFoundError("Interviewer");
    throw new ApiError(message, "UNKNOWN", 500);
  }
});

schedulingRouter.openapi(createTokenRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:write");
  requireAdminMember(c);
  const body = c.req.valid("json");
  try {
    // An archived event takes no new booking links (playa-0i3qp.11.2.39, ADR-132): the error
    // handler answers 403 EVENT_READ_ONLY.
    const token = await withWritableApplicationEvent(orgId, body.applicationId, (tx) =>
      createBookingToken(tx, orgId, body),
    );
    return c.json(token, 201);
  } catch (err) {
    if (isEventReadOnlyError(err)) throw err;
    const message = err instanceof Error ? err.message : "Failed to create booking token";
    if (message.includes("not found")) throw new NotFoundError("Resource");
    throw new ValidationError(message);
  }
});

schedulingRouter.openapi(getTokenRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const result = await getBookingToken(dbAdmin, orgId, c.req.valid("param").applicationId);
  if (!result) throw new NotFoundError("Booking token");
  return c.json(result, 200);
});

const adminBookingRoute = createRoute({
  method: "get",
  path: "/admin/scheduling/bookings/{id}",
  tags: ["Scheduling"],
  summary: "Get a booking for calendar export",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Booking",
      content: {
        "application/json": {
          schema: z.object({
            id: z.string().uuid(),
            applicationId: z.string().uuid(),
            startsAt: z.string(),
            endsAt: z.string(),
            candidateName: z.string(),
            candidateEmail: z.string(),
            timezone: z.string(),
          }),
        },
      },
    },
    404: { description: "Booking not found", content: { "application/json": { schema: ErrorSchema } } },
    ...authResponses,
  },
});
schedulingRouter.openapi(adminBookingRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  requireAdminMember(c);
  const booking = await getAdminBooking(orgId, c.req.valid("param").id);
  if (!booking) throw new NotFoundError("Booking");
  c.header("Cache-Control", "no-store");
  return c.json(booking, 200);
});
