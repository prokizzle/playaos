import { dbAdmin } from "@playa-os/db/client";
import {
  applications,
  interviewBookings,
  interviewers,
  profileCalendarFeedTokens,
  profiles,
} from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "../settings/admin";
/** Resolved feed scope (ADR-132): with `eventId`, that event's applicants; else the year's bookings. */
export interface CalendarFeedScope {
  year: number;
  eventId?: string;
}

async function activeYearScope(orgId: string): Promise<CalendarFeedScope> {
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
  return { year: active.year };
}

/**
 * Opaque subscription token is the credential, restricted to the API key's camp. It
 * lives in the server-only `profile_calendar_feed_tokens` table, never on `profiles`.
 *
 * `resolveScope` runs only after the token is accepted, so an invalid token never learns whether
 * an event exists. Without it the feed covers the active camp year's bookings.
 */
export async function getInterviewCalendarFeed(
  orgId: string,
  token: string,
  interviewerId: string,
  resolveScope?: () => Promise<CalendarFeedScope>,
) {
  const subscription = await dbAdmin.query.profileCalendarFeedTokens.findFirst({
    where: and(eq(profileCalendarFeedTokens.orgId, orgId), eq(profileCalendarFeedTokens.token, token)),
    columns: { profileId: true },
  });
  if (!subscription) return null;
  const actor = await dbAdmin.query.profiles.findFirst({
    where: and(
      eq(profiles.orgId, orgId),
      eq(profiles.id, subscription.profileId),
      eq(profiles.status, "active"),
      inArray(profiles.role, ["admin", "super_admin"]),
    ),
    columns: { id: true },
  });
  if (!actor) return null;
  const scope = resolveScope ? await resolveScope() : await activeYearScope(orgId);
  const { eventId } = scope;
  return dbAdmin
    .select({
      id: interviewBookings.id,
      startsAt: interviewBookings.startsAt,
      endsAt: interviewBookings.endsAt,
      candidateName: interviewBookings.candidateName,
      candidateEmail: interviewBookings.candidateEmail,
      candidateTimezone: interviewBookings.candidateTimezone,
      applicationId: interviewBookings.applicationId,
      interviewerName: profiles.name,
    })
    .from(interviewBookings)
    .innerJoin(interviewers, and(eq(interviewers.id, interviewBookings.interviewerId), eq(interviewers.orgId, orgId)))
    .innerJoin(profiles, and(eq(profiles.id, interviewers.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(interviewBookings.orgId, orgId),
        eq(interviewBookings.status, "confirmed"),
        ...(eventId
          ? [
              // An event's interviews are its applicants' bookings, whatever calendar year they fall in,
              // plus the year's unscoped (`event_id IS NULL`) applications no backfill attributed.
              inArray(
                interviewBookings.applicationId,
                dbAdmin
                  .select({ id: applications.id })
                  .from(applications)
                  .where(
                    and(
                      eq(applications.orgId, orgId),
                      or(
                        eq(applications.eventId, eventId),
                        and(isNull(applications.eventId), eq(applications.year, scope.year)),
                      ),
                    ),
                  ),
              ),
            ]
          : [
              gte(interviewBookings.startsAt, `${scope.year}-01-01`),
              lt(interviewBookings.startsAt, `${scope.year + 1}-01-01`),
            ]),
        interviewerId === "all" ? undefined : eq(interviewBookings.interviewerId, interviewerId),
      ),
    )
    .orderBy(asc(interviewBookings.startsAt));
}
