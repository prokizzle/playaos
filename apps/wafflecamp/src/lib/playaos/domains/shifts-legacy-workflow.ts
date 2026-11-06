import type { SupabaseClient } from "@supabase/supabase-js";
import { format, parseISO } from "date-fns";

import { validateShiftAssignment } from "@/app/(portal)/admin/shifts/utils";
import { EVENTS, track } from "@/lib/analytics";
import { getAppUrl } from "@/lib/app-url";
import { invalidate } from "@/lib/cache";
import { type CalendarEvent, generateICS } from "@/lib/calendar/ical";
import { ShiftAssignmentNotificationEmail } from "@/lib/email/templates/shift-assignment-notification";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { dispatchAdminNotification } from "@/lib/notifications/dispatcher";
import { getProfileById } from "@/lib/queries";
import { getCampYear } from "@/lib/queries/camp-years";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient } from "@/lib/supabase/server";
import type { TablesInsert } from "@/types/database";

interface TravelDates {
  arrival_date: string | null;
  departure_date: string | null;
}
interface CampYearRow extends TravelDates {
  user_id: string;
}
interface TravelDateMapResult {
  campYearMap: Map<string, TravelDates>;
  error?: string;
}
export interface ShelterForShift {
  id: string;
  name: string;
  shelter_type: string;
  members: Array<{
    id: string;
    name: string;
    available: boolean;
    reason?: string;
  }>;
  allAvailable: boolean;
  availableCount: number;
}
export interface RosterMember {
  id: string;
  name: string;
  arrival_date: string | null;
  departure_date: string | null;
  quota: {
    waffleComplete: boolean;
    dinnerComplete: boolean;
    status: "complete" | "incomplete" | "none";
    waffleCount: number;
    dinnerCount: number;
  };
}
export interface RosterShelter {
  shelterId: string | null;
  shelterName: string | null;
  members: RosterMember[];
}
function buildTravelDateMap(campYears: CampYearRow[] | null): Map<string, TravelDates> {
  return new Map(
    (campYears || []).map((campYear) => [
      campYear.user_id,
      { arrival_date: campYear.arrival_date, departure_date: campYear.departure_date },
    ]),
  );
}

async function fetchTravelDateMap(
  supabase: SupabaseClient,
  userIds: string[],
  year: number,
  options: { skipWhenEmpty?: boolean } = {},
): Promise<TravelDateMapResult> {
  if (options.skipWhenEmpty && userIds.length === 0) {
    return { campYearMap: new Map() };
  }

  const { data: campYears, error } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", year)
    .in("user_id", userIds);

  if (error) {
    return { campYearMap: new Map(), error: error.message };
  }

  return { campYearMap: buildTravelDateMap(campYears as CampYearRow[] | null) };
}

function getTravelDates(campYearMap: Map<string, TravelDates>, userId: string): TravelDates {
  return campYearMap.get(userId) ?? { arrival_date: null, departure_date: null };
}

async function notifyMemberOfShiftAssignment(supabase: SupabaseClient, shiftId: string, userId: string) {
  const { data: shift } = await supabase
    .from("shifts")
    .select("shift_date, start_time, end_time, shift_type:shift_types(name)")
    .eq("id", shiftId)
    .single();
  const { data: profile } = await getProfileById(supabase, userId, "name, email");

  if (!shift || !profile?.email) return;

  const shiftType = (shift.shift_type as unknown as { name: string } | null)?.name ?? "Shift";
  const shiftDateFormatted = format(parseISO(shift.shift_date), "EEEE, MMMM d");
  const startTime = shift.start_time?.slice(0, 5) ?? "09:00";
  const endTime = shift.end_time?.slice(0, 5) ?? "12:00";
  const firstName = profile.name?.split(" ")[0] ?? "there";
  const baseUrl = getAppUrl();
  const portalUrl = `${baseUrl}/member/shifts`;

  void dispatchAdminNotification({
    type: "shift_assigned_single",
    payload: {
      userId,
      email: profile.email,
      firstName,
      shiftType,
      shiftDateFormatted,
      startTime,
      endTime,
      shiftId,
      portalUrl,
    },
  });
}

export async function assignUserToShift(
  shiftId: string,
  userId: string,
  options?: { forceAssign?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // If not force-assigning, validate the assignment
      if (!options?.forceAssign) {
        // Get shift details
        const { data: shift } = await supabase.from("shifts").select("shift_date, year").eq("id", shiftId).single();

        // Member travel dates for the shift's own year: data, never the clock (ADR-132).
        const { data: campYear } = shift ? await getCampYear(supabase, userId, shift.year) : { data: null };

        if (shift && campYear) {
          const validation = validateShiftAssignment(shift.shift_date, {
            arrival_date: campYear.arrival_date,
            departure_date: campYear.departure_date,
          });

          if (!validation.valid) {
            throw new ActionError(validation.error ?? "Member unavailable for this date", "VALIDATION");
          }
        }
      }

      const insertData: TablesInsert<"shift_signups"> = {
        shift_id: shiftId,
        user_id: userId,
        signed_up_by_user_id: user.id,
        status: "confirmed",
        ...(options?.forceAssign ? { force_assigned: true } : {}),
      };
      const { error } = await supabase.from("shift_signups").insert(insertData);

      if (error) throw new ActionError(error.message, "DATABASE");

      notifyMemberOfShiftAssignment(supabase, shiftId, userId);

      invalidate.adminShifts();
      track(user.id, EVENTS.SHIFT_ASSIGNMENT_CREATED, { shiftId, userId });
    },
    { action: "assignUserToShift" },
  );
}

export async function assignShelterToShift(
  shiftId: string,
  shelterId: string,
  options?: { forceAssign?: boolean },
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Get shelter occupants
      const { data: assignments, error: fetchError } = await supabase
        .from("shelter_assignments")
        .select("user_id, profile:profiles!user_id(id, status)")
        .eq("shelter_id", shelterId);

      if (fetchError) throw new ActionError(fetchError.message, "DATABASE");

      const activeOccupants = (assignments || []).filter((a) => {
        const profile = a.profile as { status: string } | null;
        return profile?.status === "active";
      });

      if (activeOccupants.length === 0) {
        throw new ActionError("No active members in this shelter", "VALIDATION");
      }

      // Get shift date for validation
      const { data: shift } = await supabase.from("shifts").select("shift_date, year").eq("id", shiftId).single();

      if (!shift) throw new ActionError("Shift not found", "NOT_FOUND");

      // Travel dates for the shift's own year: data, never the clock (ADR-132).
      const occupantUserIds = activeOccupants.map((a) => a.user_id);
      const { campYearMap, error: campYearError } = await fetchTravelDateMap(supabase, occupantUserIds, shift.year);
      if (campYearError) {
        throw new ActionError(campYearError, "DATABASE");
      }

      // Validate all occupants if not force-assigning
      if (!options?.forceAssign) {
        const unavailable: string[] = [];
        for (const a of activeOccupants) {
          const profile = a.profile as { id: string };
          const dates = getTravelDates(campYearMap, a.user_id);
          const validation = validateShiftAssignment(shift.shift_date, {
            arrival_date: dates.arrival_date,
            departure_date: dates.departure_date,
          });
          if (!validation.valid) {
            unavailable.push(profile.id);
          }
        }
        if (unavailable.length > 0) {
          throw new ActionError(
            `${unavailable.length} of ${activeOccupants.length} shelter members unavailable for this date`,
            "VALIDATION",
          );
        }
      }

      // Assign each occupant (skip if already assigned)
      for (const a of activeOccupants) {
        const userId = a.user_id;

        // Check if already assigned to this shift
        const { data: existing } = await supabase
          .from("shift_signups")
          .select("id")
          .eq("shift_id", shiftId)
          .eq("user_id", userId)
          .maybeSingle();

        if (existing) {
          continue;
        }

        const insertData: TablesInsert<"shift_signups"> = {
          shift_id: shiftId,
          user_id: userId,
          signed_up_by_user_id: user.id,
          status: "confirmed",
          ...(options?.forceAssign ? { force_assigned: true } : {}),
        };

        const { error: insertError } = await supabase.from("shift_signups").insert(insertData);

        if (insertError) {
          throw new ActionError(`Failed to assign member: ${insertError.message}`, "DATABASE");
        }
        notifyMemberOfShiftAssignment(supabase, shiftId, userId);
      }

      invalidate.adminShifts();
    },
    { action: "assignShelterToShift" },
  );
}

/** `year` is the admin page's bound year: its shifts, emails and published flag, never the clock (ADR-132). */
export async function publishShiftAssignments(year: number): Promise<
  Result<{
    notificationsSent: number;
    notificationsFailed: number;
    totalMembers: number;
  }>
> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      // Get all shifts with confirmed signups and member details
      const { data: shifts, error } = await supabase
        .from("shifts")
        .select(`
          id,
          shift_date,
          start_time,
          end_time,
          shift_type:shift_types(name),
          shift_signups!shift_signups_shift_id_fkey(
            user_id,
            status,
            role,
            profile:profiles!shift_signups_user_id_fkey(name, email)
          )
        `)
        .eq("year", year);

      if (error) throw new ActionError(error.message, "DATABASE");

      if (!shifts || shifts.length === 0) {
        throw new ActionError("No confirmed shift assignments to notify", "VALIDATION");
      }

      // Group shifts by member
      const memberShifts: Map<
        string,
        {
          email: string;
          name: string;
          userId: string;
          shifts: Array<{
            shiftId: string;
            shiftType: string;
            shiftDate: string;
            rawDate: string;
            startTime: string;
            endTime: string;
            role?: string;
          }>;
        }
      > = new Map();

      for (const shift of shifts) {
        for (const signup of shift.shift_signups) {
          if (signup.status !== "confirmed") continue;
          if (!signup.profile?.email) continue;

          const existing = memberShifts.get(signup.user_id);
          const shiftInfo = {
            shiftId: shift.id,
            shiftType: shift.shift_type?.name || "Unknown",
            shiftDate: format(parseISO(shift.shift_date), "EEEE, MMMM d"),
            rawDate: shift.shift_date,
            startTime: shift.start_time?.slice(0, 5) || "09:00",
            endTime: shift.end_time?.slice(0, 5) || "12:00",
            role: signup.role || undefined,
          };

          if (existing) {
            existing.shifts.push(shiftInfo);
          } else {
            memberShifts.set(signup.user_id, {
              email: signup.profile.email,
              name: signup.profile.name || "Camper",
              userId: signup.user_id,
              shifts: [shiftInfo],
            });
          }
        }
      }

      if (memberShifts.size === 0) {
        throw new ActionError("No confirmed shift assignments to notify", "VALIDATION");
      }

      // Prepare emails with .ics calendar attachments and CMS content for all members
      const baseUrl = getAppUrl();
      const portalUrl = `${baseUrl}/member/shifts`;
      const emails: Array<{
        to: string;
        subject: string;
        react: ReturnType<typeof ShiftAssignmentNotificationEmail>;
        memberId: string;
        attachments: Array<{ content: string; filename: string; contentType: string }>;
      }> = [];

      for (const member of memberShifts.values()) {
        const firstName = member.name.split(" ")[0];
        const { subject, baseContent, templateContent } = await getEmailSendProps(
          "shift_assignment_notification",
          { firstName, portalUrl },
          { defaultSubject: `Your Shift Assignments for Burning Man ${year}` },
        );

        const calendarEvents: CalendarEvent[] = member.shifts.map((s) => ({
          uid: `shift-${s.shiftId}-${member.userId}@waffles.camp`,
          summary: `${s.shiftType}${s.role && s.role !== "volunteer" ? ` (${s.role})` : ""} — Waffles Camp`,
          date: s.rawDate,
          startTime: s.startTime,
          endTime: s.endTime,
          location: "Waffles & House, Black Rock City",
        }));
        const icsContent = generateICS(calendarEvents);

        emails.push({
          to: member.email,
          subject,
          react: ShiftAssignmentNotificationEmail({
            firstName,
            shifts: member.shifts,
            portalUrl,
            content: templateContent,
            baseContent,
          }),
          memberId: member.userId,
          attachments: [
            {
              content: icsContent,
              filename: "waffles-shifts.ics",
              contentType: "text/calendar",
            },
          ],
        });
      }

      // Mark all shifts for this year as published
      await supabase.from("shifts").update({ is_published: true }).eq("year", year);

      const bulkResult = await dispatchAdminNotification({
        type: "shift_assignments_published",
        payload: {
          emails,
          pushUserIds: Array.from(memberShifts.values()).map((m) => m.userId),
        },
      });

      if (!bulkResult) {
        throw new ActionError("Shift publish notification dispatch returned no result", "UNKNOWN");
      }

      return {
        notificationsSent: bulkResult.succeeded,
        notificationsFailed: bulkResult.failed,
        totalMembers: memberShifts.size,
      };
    },
    { action: "publishShiftAssignments" },
  );
}
