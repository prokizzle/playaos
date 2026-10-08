import { dbAdmin } from "@playa-os/db/client";
import { interviewBookings, interviewers, profileCalendarFeedTokens, profiles } from "@playa-os/db/schema";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";

import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "../settings/admin";
/**
 * Opaque subscription token is the credential, restricted to the API key's camp. It
 * lives in the server-only `profile_calendar_feed_tokens` table, never on `profiles`.
 */
export async function getInterviewCalendarFeed(orgId: string, token: string, interviewerId: string) {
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
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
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
        gte(interviewBookings.startsAt, `${active.year}-01-01`),
        lt(interviewBookings.startsAt, `${active.year + 1}-01-01`),
        interviewerId === "all" ? undefined : eq(interviewBookings.interviewerId, interviewerId),
      ),
    )
    .orderBy(asc(interviewBookings.startsAt));
}
