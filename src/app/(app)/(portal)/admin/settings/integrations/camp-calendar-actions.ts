"use server";

import { eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { appConfig } from "@/lib/drizzle/schema/schema";
import { AuthError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { createCalendar, listCalendars } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";

export async function getCampCalendarConfig() {
  const { orgId } = await requireOrgContext();

  const config = await db.query.appConfig.findFirst({
    where: eq(appConfig.orgId, orgId),
    columns: { campGoogleCalendarId: true, campGoogleCalendarName: true },
  });

  if (!config?.campGoogleCalendarId) return null;

  return {
    id: config.campGoogleCalendarId,
    name: config.campGoogleCalendarName ?? "Camp Calendar",
  };
}

export async function saveCampCalendar(calendarId: string, calendarName: string) {
  return withErrorHandling(
    async () => {
      const { orgId, role } = await requireOrgContext();
      if (role !== "super_admin") throw new AuthError("Only super admins can configure the camp calendar");

      await db
        .insert(appConfig)
        .values({
          orgId,
          campGoogleCalendarId: calendarId,
          campGoogleCalendarName: calendarName,
          updatedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: appConfig.orgId,
          set: {
            campGoogleCalendarId: calendarId,
            campGoogleCalendarName: calendarName,
            updatedAt: new Date().toISOString(),
          },
        });

      invalidate.adminIntegrations();
    },
    { action: "saveCampCalendar" },
  );
}

export async function createAndSaveCampCalendar(calendarName: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      if (role !== "super_admin") throw new AuthError("Only super admins can configure the camp calendar");

      const accessToken = await getValidGoogleAccessToken(userId);
      const calendar = await createCalendar(accessToken, calendarName);

      await db
        .insert(appConfig)
        .values({
          orgId,
          campGoogleCalendarId: calendar.id,
          campGoogleCalendarName: calendar.summary,
          updatedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: appConfig.orgId,
          set: {
            campGoogleCalendarId: calendar.id,
            campGoogleCalendarName: calendar.summary,
            updatedAt: new Date().toISOString(),
          },
        });

      invalidate.adminIntegrations();
      return { id: calendar.id, name: calendar.summary };
    },
    { action: "createAndSaveCampCalendar" },
  );
}

export async function getWritableCalendars() {
  return withErrorHandling(
    async () => {
      const { userId } = await requireOrgContext();
      const accessToken = await getValidGoogleAccessToken(userId);
      return listCalendars(accessToken);
    },
    { action: "getWritableCalendars" },
  );
}
