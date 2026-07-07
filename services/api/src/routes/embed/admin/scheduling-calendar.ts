import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  disconnectCalendar,
  getCalendarStatus,
  listInterviewerCalendars,
  selectCalendar,
} from "@playa-os/portal-data/scheduling/oauth";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for interview scheduling calendar integration (PLA-726).
 * Mounted at /api/embed/v1/admin/scheduling/calendar.
 * Bearer-only admin JWT. Uses existing Google OAuth token infrastructure.
 */
const embedAdminSchedulingCalendar = new Hono();

// GET /admin/scheduling/calendar/:interviewerId/status
embedAdminSchedulingCalendar.get("/:interviewerId/status", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  try {
    const status = await getCalendarStatus(dbAdmin, auth.orgId, c.req.param("interviewerId"));
    return c.json(status, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to get status";
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

// GET /admin/scheduling/calendar/:interviewerId/calendars
embedAdminSchedulingCalendar.get("/:interviewerId/calendars", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  try {
    const interviewer = await dbAdmin.query.interviewers.findFirst({
      columns: { userId: true },
      where: (t, { and, eq }) => and(eq(t.id, c.req.param("interviewerId")), eq(t.orgId, auth.orgId)),
    });
    if (!interviewer) return c.json({ error: "Interviewer not found", code: "not_found" }, 404);

    const calendars = await listInterviewerCalendars(interviewer.userId);
    return c.json({ calendars }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to list calendars";
    if (message.includes("NOT_CONNECTED")) return c.json({ error: message, code: "not_connected" }, 400);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

const selectSchema = z.object({
  calendarId: z.string().min(1),
  calendarName: z.string().optional(),
});

// PUT /admin/scheduling/calendar/:interviewerId/select
embedAdminSchedulingCalendar.put("/:interviewerId/select", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = selectSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  try {
    const result = await selectCalendar(dbAdmin, auth.orgId, {
      interviewerId: c.req.param("interviewerId"),
      calendarId: parsed.data.calendarId,
      calendarName: parsed.data.calendarName,
    });
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to select calendar";
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

// POST /admin/scheduling/calendar/:interviewerId/disconnect
embedAdminSchedulingCalendar.post("/:interviewerId/disconnect", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  try {
    const result = await disconnectCalendar(dbAdmin, auth.orgId, c.req.param("interviewerId"));
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to disconnect";
    if (message.includes("not found")) return c.json({ error: message, code: "not_found" }, 404);
    return c.json({ error: message, code: "server_error" }, 500);
  }
});

export { embedAdminSchedulingCalendar };
