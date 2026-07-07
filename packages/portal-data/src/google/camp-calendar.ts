// Camp-calendar access resolver. Prefers the org-level connection
// (org_google_connections); falls back to the legacy app_config + admin-token
// path during the back-compat window (no token auto-migration — re-connect
// required). See ADR-027 and the dual-auth design.

import { dbAdmin } from "@playa-os/db/client";
import { appConfig } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { GOOGLE_CALENDAR_SCOPES } from "./constants";
import { hasAllScopes } from "./scopes";
import { getOrgGoogleCalendar, getValidGoogleAccessToken, getValidOrgGoogleAccessToken } from "./tokens";

export interface CampCalendarSelection {
  source: "org" | "legacy";
  calendar: { id: string; name: string };
}

export interface CampCalendarAccess extends CampCalendarSelection {
  accessToken: string;
}

/**
 * Resolve WHICH camp calendar to use and where it comes from — without fetching
 * (or refreshing) any access token. Read-only callers (e.g. settings display)
 * use this so they never trigger a token refresh or throw when the legacy
 * fallback user has no Google token.
 *
 * - Prefers the org_google_connections row's chosen calendar.
 * - Falls back to app_config.campGoogleCalendarId (legacy path).
 * - Returns null if neither is configured.
 */
export async function resolveCampCalendarSelection(orgId: string): Promise<CampCalendarSelection | null> {
  const orgCalendar = await getOrgGoogleCalendar(orgId);
  if (orgCalendar?.calendarId) {
    return {
      source: "org",
      calendar: { id: orgCalendar.calendarId, name: orgCalendar.calendarName ?? "Camp Calendar" },
    };
  }

  const config = await dbAdmin.query.appConfig.findFirst({
    where: eq(appConfig.orgId, orgId),
    columns: { campGoogleCalendarId: true, campGoogleCalendarName: true },
  });
  if (!config?.campGoogleCalendarId) return null;

  return {
    source: "legacy",
    calendar: { id: config.campGoogleCalendarId, name: config.campGoogleCalendarName ?? "Camp Calendar" },
  };
}

/**
 * Resolve a valid access token + chosen calendar for the org's camp calendar.
 *
 * - org source → the org token (refreshes itself); the org connection's token
 *   is scope-gated at connect time, so no per-admin check is needed here.
 * - legacy source → the supplied admin's PERSONAL token, until the org re-connects
 *   at the platform. The admin's calendar scopes can be revoked (see removeScopes),
 *   so gate on them here before fetching the token — otherwise we'd hand back a
 *   token that 403s on the actual calendar call.
 * - Returns null if neither is configured (or the legacy admin lacks calendar scopes).
 */
export async function resolveCampCalendarAccess(
  orgId: string,
  fallbackUserId: string,
): Promise<CampCalendarAccess | null> {
  const selection = await resolveCampCalendarSelection(orgId);
  if (!selection) return null;

  if (selection.source === "org") {
    const accessToken = await getValidOrgGoogleAccessToken(orgId);
    return { ...selection, accessToken };
  }

  // Legacy path: the camp calendar rides on the viewing admin's personal token,
  // so require the admin still has all calendar scopes before fetching the token.
  if (!(await hasAllScopes(fallbackUserId, GOOGLE_CALENDAR_SCOPES))) return null;
  const accessToken = await getValidGoogleAccessToken(fallbackUserId);
  return { ...selection, accessToken };
}
