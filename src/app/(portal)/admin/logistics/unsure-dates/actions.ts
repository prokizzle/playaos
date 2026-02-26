"use server";

import { sendBulkEmails, sendEmail } from "@/lib/email/client";
import { TravelDateNudgeEmail } from "@/lib/email/templates/travel-date-nudge";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import {
  fetchEmailBaseContent,
  fetchEmailTemplateContent,
  getEmailSendProps,
  interpolateTemplateContent,
  interpolateVariables,
} from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

const PROFILE_URL = `${process.env.NEXT_PUBLIC_SITE_URL || "https://waffles.camp"}/member/profile`;

interface UnsureMember {
  id: string;
  email: string;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

export async function getUnsureDateMembers() {
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get all attending members' camp year data
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", currentYear);

  // Find those missing arrival or departure date
  const missingDates = (campYears ?? []).filter((cy) => !cy.arrival_date || !cy.departure_date);
  const missingUserIds = missingDates.map((cy) => cy.user_id);
  const campYearMap = new Map(missingDates.map((cy) => [cy.user_id, cy]));

  if (missingUserIds.length === 0) return { members: [] as UnsureMember[] };

  // Fetch profiles for those users
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("id, email, first_name, name")
    .eq("status", "active")
    .in("id", missingUserIds)
    .order("name");

  if (error) return { error: error.message };

  const members: UnsureMember[] = (profiles ?? []).map((p) => {
    const cy = campYearMap.get(p.id);
    return {
      id: p.id,
      email: p.email,
      first_name: p.first_name,
      name: p.name,
      arrival_date: cy?.arrival_date ?? null,
      departure_date: cy?.departure_date ?? null,
    };
  });

  return { members };
}

export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const currentYear = new Date().getFullYear();

      const [{ data: member, error: fetchError }, { data: campYear }] = await Promise.all([
        supabase.from("profiles").select("id, email, first_name, name").eq("id", userId).single(),
        supabase
          .from("member_camp_years")
          .select("arrival_date, departure_date")
          .eq("user_id", userId)
          .eq("year", currentYear)
          .maybeSingle(),
      ]);

      if (fetchError || !member) throw new Error("Member not found");

      const firstName = member.first_name || member.name?.split(" ")[0] || "Camper";
      const missingArrival = !campYear?.arrival_date;
      const missingDeparture = !campYear?.departure_date;

      if (!missingArrival && !missingDeparture) {
        return; // Nothing to nudge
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
        { defaultSubject: "Please confirm your travel dates for Burning Man" },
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
      });
    },
    { action: "sendDateNudge" },
  );
}

export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const currentYear = new Date().getFullYear();

      const [{ data: profiles, error: fetchError }, { data: campYears }] = await Promise.all([
        supabase.from("profiles").select("id, email, first_name, name").in("id", userIds),
        supabase
          .from("member_camp_years")
          .select("user_id, arrival_date, departure_date")
          .in("user_id", userIds)
          .eq("year", currentYear),
      ]);

      if (fetchError || !profiles) throw new Error("Failed to fetch members");

      const campYearMap = new Map((campYears ?? []).map((cy) => [cy.user_id, cy]));

      const membersToNudge = profiles.filter((m) => {
        const cy = campYearMap.get(m.id);
        return !cy?.arrival_date || !cy?.departure_date;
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
        emails.push({
          to: m.email,
          subject,
          react: TravelDateNudgeEmail({
            firstName,
            profileUrl: PROFILE_URL,
            missingArrival,
            missingDeparture,
            content: templateContent,
            baseContent,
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
