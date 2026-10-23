"use server";

import { type AdminPortalProfileFields, profileHasAdminPortalAccess } from "@/lib/auth/admin-portal-access";
import { sendBulkEmails, sendEmail } from "@/lib/email/client";
import { TravelDateNudgeEmail } from "@/lib/email/templates/travel-date-nudge";
import { withUnsubscribeUrl } from "@/lib/email/unsubscribe";
import { ActionError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import {
  type AttendeeMissingTravelDates,
  getHeadcountYear,
  getProfileById,
  HEADCOUNT_ATTENDEE_ROLES,
  listAttendeesMissingTravelDates,
} from "@/lib/queries";
import {
  fetchEmailBaseContent,
  fetchEmailTemplateContent,
  getEmailSendProps,
  interpolateTemplateContent,
  interpolateVariables,
} from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

// NEXT_PUBLIC_APP_URL is the variable the rest of the app uses and the only one
// documented in .env.example. This file was the sole reader of a
// NEXT_PUBLIC_SITE_URL that is set nowhere, so the nudge's one CTA always fell
// back to an unrelated domain.
const PROFILE_URL = `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/member/profile`;

export type UnsureMember = AttendeeMissingTravelDates;

/**
 * Attending members who still owe travel dates.
 *
 * Delegates to the shared contract so this roster equals
 * `daily_headcount.unknown_dates` — the number the food projection is built on.
 */
export async function getUnsureDateMembers() {
  assertLegacyBackend("Travel date nudges — use /admin/logistics/unsure-dates on the PlayaOS portal");
  const supabase = createServiceClient();
  return listAttendeesMissingTravelDates(supabase, getHeadcountYear());
}

/**
 * Defence in depth for the two actions that send mail.
 *
 * /admin/* is already gated in middleware and in the portal layout, but these
 * actions reach members' inboxes on a service-role client, so they re-check
 * rather than inherit. Uses the same predicate as the layout so nobody who can
 * open the page today loses the buttons on it.
 */
async function requireAdminCaller(supabase: ReturnType<typeof createServiceClient>) {
  const user = await requireAuth();
  const { data: caller, error } = await getProfileById(supabase, user.id, "id, role, admin_roles, is_developer");
  // A failed lookup is an infrastructure problem, not a rejected admin. Reporting
  // it as "Admin access required" sends whoever is on call hunting permissions.
  if (error) {
    throw new ActionError(`Failed to verify admin access: ${error.message}`, "DATABASE");
  }
  if (!profileHasAdminPortalAccess(caller as AdminPortalProfileFields | null)) {
    throw new ForbiddenError("Admin access required");
  }
}

export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Travel date nudges — use /admin/logistics/unsure-dates on the PlayaOS portal");
      const supabase = createServiceClient();
      await requireAdminCaller(supabase);
      const currentYear = getHeadcountYear();

      const [{ data: member, error: fetchError }, { data: campYear, error: campYearError }] = await Promise.all([
        getProfileById(supabase, userId, "id, email, first_name, name, role"),
        supabase
          .from("member_camp_years")
          .select("arrival_date, departure_date, attendance_response")
          .eq("user_id", userId)
          .eq("year", currentYear)
          .maybeSingle(),
      ]);

      if (fetchError || !member) throw new Error("Member not found");
      if (campYearError) throw new Error(campYearError.message);

      // A missing camp-year row is not "both dates unsure" — it means this
      // member never registered for the year, and chasing them for travel dates
      // to an event they have not signed up for is worse than sending nothing.
      if (!campYear) {
        throw new Error("Member has no camp year record for this year");
      }
      if (campYear.attendance_response !== "attending") {
        throw new Error("Member has not confirmed they are attending this year");
      }
      if (!HEADCOUNT_ATTENDEE_ROLES.includes(member.role as (typeof HEADCOUNT_ATTENDEE_ROLES)[number])) {
        throw new Error("Only members and admins can be nudged for travel dates");
      }

      const firstName = member.first_name || member.name?.split(" ")[0] || "Camper";
      const missingArrival = !campYear.arrival_date;
      const missingDeparture = !campYear.departure_date;

      // Both dates arrived since the page rendered. Report the no-op honestly
      // rather than letting withErrorHandling dress it up as a successful send.
      if (!missingArrival && !missingDeparture) {
        return { sent: false as const, reason: "dates_already_set" as const };
      }

      const dateLabel =
        missingArrival && missingDeparture
          ? "arrival and departure dates"
          : missingArrival
            ? "arrival date"
            : "departure date";
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        "travel_date_nudge",
        { firstName, profileUrl: PROFILE_URL, dateLabel, both: missingArrival && missingDeparture ? "true" : "false" },
        { defaultSubject: "Please confirm your travel dates for Burning Man", memberId: userId },
      );
      await sendEmail({
        to: member.email,
        subject,
        react: TravelDateNudgeEmail({
          firstName,
          profileUrl: PROFILE_URL,
          missingArrival,
          missingDeparture,
          content: templateContent,
          baseContent,
        }),
        memberId: userId,
        emailType: "travel_date_nudge",
        templateVariables: { firstName, profileUrl: PROFILE_URL, missingArrival, missingDeparture },
      });

      return { sent: true as const };
    },
    { action: "sendDateNudge" },
  );
}

export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Travel date nudges — use /admin/logistics/unsure-dates on the PlayaOS portal");
      const supabase = createServiceClient();
      await requireAdminCaller(supabase);
      const currentYear = getHeadcountYear();

      // Re-derive the population server-side rather than trusting the ids the
      // client posted. Without the attendance and role filters this loop mails
      // "please confirm your travel dates" to people who already answered
      // not_attending.
      const [{ data: profiles, error: fetchError }, { data: campYears, error: campYearError }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, email, first_name, name")
          .in("id", userIds)
          .in("role", [...HEADCOUNT_ATTENDEE_ROLES]),
        supabase
          .from("member_camp_years")
          .select("user_id, arrival_date, departure_date")
          .in("user_id", userIds)
          .eq("year", currentYear)
          .eq("attendance_response", "attending"),
      ]);

      if (fetchError || !profiles) throw new Error("Failed to fetch members");
      if (campYearError) throw new Error(campYearError.message);

      const campYearMap = new Map((campYears ?? []).map((cy) => [cy.user_id, cy]));

      const membersToNudge = profiles.filter((m) => {
        const cy = campYearMap.get(m.id);
        // No row survived the attending filter, so this member is out of scope.
        if (!cy) return false;
        return !cy.arrival_date || !cy.departure_date;
      });
      if (membersToNudge.length === 0) return { sent: 0 };

      // Fetch Storyblok content once for all members (avoids N+1 CMS calls)
      const [baseContent, rawTemplate] = await Promise.all([
        fetchEmailBaseContent("published"),
        fetchEmailTemplateContent("travel_date_nudge", "published"),
      ]);

      const emails: Array<{
        to: string;
        subject: string;
        react: ReturnType<typeof TravelDateNudgeEmail>;
        memberId: string;
      }> = [];
      for (const m of membersToNudge) {
        const cy = campYearMap.get(m.id);
        const missingArrival = !cy?.arrival_date;
        const missingDeparture = !cy?.departure_date;
        const firstName = m.first_name || m.name?.split(" ")[0] || "Camper";
        const dateLabel =
          missingArrival && missingDeparture
            ? "arrival and departure dates"
            : missingArrival
              ? "arrival date"
              : "departure date";
        const vars = {
          firstName,
          profileUrl: PROFILE_URL,
          dateLabel,
          both: missingArrival && missingDeparture ? "true" : "false",
        };
        const subject =
          rawTemplate?.subject != null && rawTemplate.subject.trim() !== ""
            ? interpolateVariables(rawTemplate.subject, vars)
            : "Please confirm your travel dates for Burning Man";
        const templateContent = rawTemplate ? interpolateTemplateContent(rawTemplate, vars) : null;
        const enrichedBase = (await withUnsubscribeUrl(baseContent, m.id)) ?? baseContent;
        emails.push({
          to: m.email,
          subject,
          react: TravelDateNudgeEmail({
            firstName,
            profileUrl: PROFILE_URL,
            missingArrival,
            missingDeparture,
            content: templateContent,
            baseContent: enrichedBase,
          }),
          memberId: m.id,
        });
      }

      const result = await sendBulkEmails(emails, "travel_date_nudge");
      return { sent: result.succeeded, failed: result.failed };
    },
    { action: "sendBulkDateNudges" },
  );
}
