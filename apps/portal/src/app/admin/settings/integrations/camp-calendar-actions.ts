"use server";

import { dbAdmin } from "@playa-os/db/client";
import { appConfig } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { createCalendar, listCalendars } from "@playa-os/portal-data/google/calendar";
import { resolveCampCalendarSelection } from "@playa-os/portal-data/google/camp-calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { invalidate } from "@playa-os/portal-infra/cache";
import { adminReadOrFallback, ForbiddenError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

export async function getCampCalendarConfig() {
  return adminReadOrFallback(async () => {
    const { orgId } = await requireAdminContext();

    // Read-only config fetch — only needs {id, name}; must NOT fetch/refresh a token
    // (the legacy fallback user may have no Google token, which previously threw).
    const selection = await resolveCampCalendarSelection(orgId);
    if (!selection) return null;

    return { id: selection.calendar.id, name: selection.calendar.name };
  }, null);
}

export async function saveCampCalendar(calendarId: string, calendarName: string) {
  return withErrorHandling(
    async () => {
      const { orgId, role } = await requireAdminContext();
      if (role !== "super_admin") throw new ForbiddenError("Only super admins can configure the camp calendar");

      await dbAdmin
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
      const { orgId, userId, role } = await requireAdminContext();
      if (role !== "super_admin") throw new ForbiddenError("Only super admins can configure the camp calendar");

      const accessToken = await getValidGoogleAccessToken(userId);
      const calendar = await createCalendar(accessToken, calendarName);

      await dbAdmin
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
      const { userId, role } = await requireAdminContext();
      if (role !== "super_admin") throw new ForbiddenError("Only super admins can configure the camp calendar");

      const accessToken = await getValidGoogleAccessToken(userId);
      return listCalendars(accessToken);
    },
    { action: "getWritableCalendars" },
  );
}
