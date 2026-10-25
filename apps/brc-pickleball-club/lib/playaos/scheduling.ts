import "server-only";
import * as Sentry from "@sentry/nextjs";
import { ApiClientError, type AvailabilityWindow } from "@playaos/api-client";
import { playaos } from "./client";
import type { BrcAdminContext } from "./admin-context";
import { toAvailabilityMinute } from "./scheduling-time";
import { getApplication } from "./application";

function reportSchedulingError(error: unknown, op: string): never {
  Sentry.captureException(error, { tags: { kind: "playaos", op } });
  throw error;
}
export async function readSchedulingSettings(ctx: BrcAdminContext) {
  return ctx.client.scheduling.adminSettings();
}
async function actorInterviewer(ctx: BrcAdminContext) {
  const settings = await readSchedulingSettings(ctx);
  if (!settings.interviewer) throw new Error("Your interviewer setup is not configured. Contact camp leadership.");
  return { settings, interviewerId: settings.interviewer.id };
}
export async function getAvailability(ctx: BrcAdminContext) {
  const { interviewerId } = await actorInterviewer(ctx);
  return ctx.client.admin.scheduling.availability.get(interviewerId);
}
export async function setAvailability(ctx: BrcAdminContext, windows: AvailabilityWindow[]) {
  const { interviewerId, settings } = await actorInterviewer(ctx);
  if (settings.availability.some((window) => window.timezone !== "America/Los_Angeles"))
    throw new Error("This schedule uses a timezone this editor cannot preserve. Reload availability before editing.");
  if (
    settings.availability.some(
      (window) => toAvailabilityMinute(window.startTime) === null || toAvailabilityMinute(window.endTime) === null,
    )
  )
    throw new Error("This schedule uses seconds this editor cannot preserve. Reload availability before editing.");
  const normalized = windows.map((window) => {
    const startTime = toAvailabilityMinute(window.startTime);
    const endTime = toAvailabilityMinute(window.endTime);
    if (startTime === null || endTime === null) throw new Error("Availability must use whole minutes.");
    return { ...window, startTime, endTime };
  });
  return ctx.client.admin.scheduling.availability.set(interviewerId, { windows: normalized });
}
export async function createBookingToken(ctx: BrcAdminContext, applicationId: string, bookingLinkId: string) {
  const application = await getApplication(ctx, applicationId);
  if (!application) throw new Error("Application is unavailable in the current camp year.");
  const settings = await readSchedulingSettings(ctx);
  if (!settings.bookingLinks?.some((link) => link.id === bookingLinkId))
    throw new Error("This booking link configuration is unavailable.");
  return ctx.client.admin.scheduling.bookingTokens.create({ applicationId, bookingLinkId });
}
export async function getBookingToken(ctx: BrcAdminContext, applicationId: string) {
  try {
    return await ctx.client.admin.scheduling.bookingTokens.get(applicationId);
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
}
export async function getCalendarStatus(ctx: BrcAdminContext) {
  const { interviewerId } = await actorInterviewer(ctx);
  return ctx.client.admin.scheduling.calendar.status(interviewerId);
}
export async function listCalendars(ctx: BrcAdminContext) {
  const { settings, interviewerId } = await actorInterviewer(ctx);
  if (!settings.googleConnected) throw new Error("Google Calendar is not connected for your account.");
  return ctx.client.admin.scheduling.calendar.listCalendars(interviewerId);
}
export async function selectCalendar(ctx: BrcAdminContext, calendarId: string) {
  const { settings, interviewerId } = await actorInterviewer(ctx);
  if (!settings.googleConnected) throw new Error("Google Calendar is not connected for your account.");
  const { calendars } = await ctx.client.admin.scheduling.calendar.listCalendars(interviewerId);
  const calendar = calendars.find((item) => item.id === calendarId);
  if (!calendar) throw new Error("This calendar is not available for your account.");
  return ctx.client.admin.scheduling.calendar.select(interviewerId, {
    calendarId: calendar.id,
    calendarName: calendar.summary,
  });
}
export async function disconnectCalendar(ctx: BrcAdminContext) {
  const { interviewerId } = await actorInterviewer(ctx);
  return ctx.client.admin.scheduling.calendar.disconnect(interviewerId);
}

// Applicant-facing booking uses its public opaque token contract, never an administrator credential.
export async function getSlots(token: string) {
  try {
    return await playaos.schedule.getSlots(token);
  } catch (error) {
    reportSchedulingError(error, "schedule-get-slots");
  }
}
export async function bookSlot(
  token: string,
  payload: { slotUtcStart: string; name: string; email: string; timezone?: string },
) {
  try {
    return await playaos.schedule.book(token, payload);
  } catch (error) {
    reportSchedulingError(error, "schedule-book");
  }
}
export async function cancelBooking(token: string) {
  try {
    return await playaos.schedule.cancel(token);
  } catch (error) {
    reportSchedulingError(error, "schedule-cancel");
  }
}
