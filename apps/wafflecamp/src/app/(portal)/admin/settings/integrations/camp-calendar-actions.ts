"use server";

import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import { invalidate } from "@/lib/cache";
import { ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createCalendar, listCalendars } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";

export type CampCalendarConfig = { id: string; name: string };

async function requireSuperAdmin() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, admin_roles, is_developer")
    .eq("id", user.id)
    .single();
  const superAdmin = isSuperAdmin(getAdminRolesFromProfile(profile), profile?.is_developer === true);
  if (!profile || !superAdmin) {
    throw new ForbiddenError("Only super admins can change this setting");
  }
  return user;
}

export async function getCampCalendarConfig(): Promise<CampCalendarConfig | null> {
  assertLegacyBackend("Camp calendar");
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("app_config")
    .select("camp_google_calendar_id, camp_google_calendar_name")
    .single();

  if (!data?.camp_google_calendar_id) return null;
  return { id: data.camp_google_calendar_id, name: data.camp_google_calendar_name ?? data.camp_google_calendar_id };
}

export async function getWritableCalendars() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Camp calendar");
      const user = await requireAuth();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      return await listCalendars(accessToken);
    },
    { action: "getWritableCalendars" },
  );
}

export async function saveCampCalendar(calendarId: string, calendarName: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Camp calendar");
      await requireSuperAdmin();
      const supabase = createServiceClient();
      await supabase
        .from("app_config")
        .update({
          camp_google_calendar_id: calendarId,
          camp_google_calendar_name: calendarName,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "default");
      invalidate.adminIntegrations();
    },
    { action: "saveCampCalendar" },
  );
}

export async function createAndSaveCampCalendar() {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Camp calendar");
      const user = await requireSuperAdmin();
      const supabase = createServiceClient();
      const accessToken = await getValidGoogleAccessToken(supabase, user.id);
      const calendar = await createCalendar(accessToken, "Waffles & House");
      await supabase
        .from("app_config")
        .update({
          camp_google_calendar_id: calendar.id,
          camp_google_calendar_name: calendar.summary,
          updated_at: new Date().toISOString(),
        })
        .eq("id", "default");
      invalidate.adminIntegrations();
      return { id: calendar.id, name: calendar.summary };
    },
    { action: "createAndSaveCampCalendar" },
  );
}
