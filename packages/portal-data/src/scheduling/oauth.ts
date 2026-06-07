import type { DbSchema } from "@playa-os/db/client";
import { interviewers } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { listCalendars } from "../google/calendar";
import { getValidGoogleAccessToken, hasGoogleTokens } from "../google/tokens";

export interface CalendarStatus {
  connected: boolean;
  provider: string;
  calendarId: string | null;
  calendarName?: string | null;
}

export interface SelectCalendarInput {
  interviewerId: string;
  calendarId: string;
  calendarName?: string;
}

/**
 * Check if an interviewer has Google Calendar connected and which calendar
 * they've selected for interview scheduling.
 */
export async function getCalendarStatus(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  interviewerId: string,
): Promise<CalendarStatus> {
  const interviewer = await client.query.interviewers.findFirst({
    columns: {
      id: true,
      userId: true,
      schedulingType: true,
      googleCalendarId: true,
    },
    where: and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)),
  });
  if (!interviewer) throw new Error("Interviewer not found");

  const connected = await hasGoogleTokens(interviewer.userId);

  return {
    connected,
    provider: interviewer.schedulingType ?? "manual",
    calendarId: interviewer.googleCalendarId,
  };
}

/**
 * List available Google Calendars for the interviewer to choose from.
 * Requires the interviewer to have already connected Google OAuth.
 */
export async function listInterviewerCalendars(
  interviewerUserId: string,
): Promise<{ id: string; summary: string; primary?: boolean }[]> {
  const accessToken = await getValidGoogleAccessToken(interviewerUserId);
  return listCalendars(accessToken);
}

/**
 * Select which Google Calendar to use for interview scheduling.
 * Stores the choice on the interviewer record.
 */
export async function selectCalendar(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: SelectCalendarInput,
): Promise<{ calendarId: string }> {
  const interviewer = await client.query.interviewers.findFirst({
    columns: { id: true, userId: true },
    where: and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, orgId)),
  });
  if (!interviewer) throw new Error("Interviewer not found");

  // Verify tokens exist and are valid
  await getValidGoogleAccessToken(interviewer.userId);

  await client
    .update(interviewers)
    .set({
      googleCalendarId: input.calendarId,
      schedulingType: "google",
    })
    .where(eq(interviewers.id, input.interviewerId));

  return { calendarId: input.calendarId };
}

/**
 * Disconnect Google Calendar from an interviewer (clears calendar selection).
 * Does NOT delete the OAuth tokens — only clears the interviewer's calendar choice.
 */
export async function disconnectCalendar(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  interviewerId: string,
): Promise<{ disconnected: boolean }> {
  const interviewer = await client.query.interviewers.findFirst({
    columns: { id: true },
    where: and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)),
  });
  if (!interviewer) throw new Error("Interviewer not found");

  await client
    .update(interviewers)
    .set({
      googleCalendarId: "primary",
      schedulingType: "manual",
    })
    .where(eq(interviewers.id, interviewerId));

  return { disconnected: true };
}
