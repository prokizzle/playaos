"use server";

import { db } from "@playa-os/db/client";
import { appConfig } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { createCalendar, listCalendars } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { invalidate } from "@playa-os/portal-infra/cache";
import { AuthError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { eq } from "drizzle-orm";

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
