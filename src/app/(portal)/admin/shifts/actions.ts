"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { format, parseISO } from "date-fns";

import { EVENTS, track } from "@/lib/analytics";
import { getAppUrl } from "@/lib/app-url";
import { invalidate } from "@/lib/cache";
import { type CalendarEvent, generateICS } from "@/lib/calendar/ical";
import { sendBulkEmails, sendEmail } from "@/lib/email/client";
import { ShiftAssignmentNotificationEmail } from "@/lib/email/templates/shift-assignment-notification";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getCampYear } from "@/lib/queries/camp-years";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient } from "@/lib/supabase/server";

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "./utils";

/** Fire-and-forget: notify a member they were assigned to a shift (email + push). Used by assignUserToShift and assignShelterToShift. */
async function notifyMemberOfShiftAssignment(supabase: SupabaseClient, shiftId: string, userId: string) {
  const { data: shift } = await supabase
    .from("shifts")
    .select("shift_date, start_time, end_time, shift_type:shift_types(name)")
    .eq("id", shiftId)
    .single();
  const { data: profile } = await supabase.from("profiles").select("name, email").eq("id", userId).single();

  if (!shift || !profile?.email) return;

  const shiftType = (shift.shift_type as unknown as { name: string } | null)?.name ?? "Shift";
  const shiftDateFormatted = format(parseISO(shift.shift_date), "EEEE, MMMM d");
  const startTime = shift.start_time?.slice(0, 5) ?? "09:00";
  const endTime = shift.end_time?.slice(0, 5) ?? "12:00";
  const firstName = profile.name?.split(" ")[0] ?? "there";
  const baseUrl = getAppUrl();
  const portalUrl = `${baseUrl}/member/shifts`;

  const { subject, baseContent, templateContent } = await getEmailSendProps(
    "shift_assignment_notification",
    { firstName, portalUrl },
    { defaultSubject: `You've been assigned to a shift – ${shiftType} on ${shiftDateFormatted}` },
  );
  sendEmail({
    to: profile.email,
    subject,
    react: ShiftAssignmentNotificationEmail({
      firstName,
      shifts: [{ shiftType, shiftDate: shiftDateFormatted, startTime, endTime }],
      portalUrl,
      content: templateContent,
      baseContent,
    }),
    memberId: userId,
    emailType: "shift_assignment_notification",
    // biome-ignore lint/suspicious/noEmptyBlockStatements: fire-and-forget, errors are intentionally swallowed
  }).catch(() => {});

  sendPush({
    userIds: [userId],
    title: "Shift assignment",
    body: `${shiftType} on ${shiftDateFormatted} at ${startTime}`,
    category: "shift_assignment_notification",
    data: { shiftId },
  }).catch(pushNoop);
}

export async function createShiftType(formData: FormData) {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const description = formData.get("description") as string;
  const durationHours = parseFloat(formData.get("duration_hours") as string);

  const { error } = await supabase.from("shift_types").insert({ name, description, duration_hours: durationHours });

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

export async function updateShiftType(
  shiftTypeId: string,
  updates: { name?: string; description?: string; duration_hours?: number },
) {
  const supabase = await createClient();
  const { error } = await supabase.from("shift_types").update(updates).eq("id", shiftTypeId);
  if (error) return { error: error.message };
  invalidate.adminShifts();
  return { success: true };
}

export async function deleteShiftType(shiftTypeId: string) {
  const supabase = await createClient();
  // Check if any shifts use this type
  const { count } = await supabase
    .from("shifts")
    .select("id", { count: "exact", head: true })
    .eq("shift_type_id", shiftTypeId);
  if (count && count > 0) {
    return { error: `Cannot delete: ${count} shift(s) use this type. Delete those shifts first.` };
  }
  const { error } = await supabase.from("shift_types").delete().eq("id", shiftTypeId);
  if (error) return { error: error.message };
  invalidate.adminShifts();
  return { success: true };
}

export async function createShift(formData: FormData) {
  const supabase = await createClient();

  const shiftTypeId = formData.get("shift_type_id") as string;
  const shiftDate = formData.get("shift_date") as string;
  const startTime = formData.get("start_time") as string;
  const endTime = formData.get("end_time") as string;
  const maxSlots = parseInt(formData.get("max_slots") as string, 10);
  const notes = formData.get("notes") as string;
  const year = new Date().getFullYear();

  const { error } = await supabase.from("shifts").insert({
    shift_type_id: shiftTypeId,
    shift_date: shiftDate,
    start_time: startTime,
    end_time: endTime,
    max_slots: maxSlots,
    notes,
    year,
  });

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

export async function bulkCreateShifts(
  shiftTypeId: string,
  dates: string[],
  startTime: string,
  endTime: string,
  maxSlots: number,
) {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const shifts = dates.map((date) => ({
    shift_type_id: shiftTypeId,
    shift_date: date,
    start_time: startTime,
    end_time: endTime,
    max_slots: maxSlots,
    year,
  }));

  const { error } = await supabase.from("shifts").insert(shifts);

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

export async function deleteShift(shiftId: string) {
  const supabase = await createClient();

  // First delete signups — abort if this fails to prevent orphaned data
  const { error: signupError } = await supabase.from("shift_signups").delete().eq("shift_id", shiftId);
  if (signupError) return { error: `Failed to delete signups: ${signupError.message}` };

  const { error } = await supabase.from("shifts").delete().eq("id", shiftId);

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

export async function updateShift(
  shiftId: string,
  updates: { max_slots?: number; notes?: string; start_time?: string; end_time?: string },
) {
  const supabase = await createClient();

  const { error } = await supabase.from("shifts").update(updates).eq("id", shiftId);

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

export async function assignUserToShift(
  shiftId: string,
  userId: string,
  adminUserId: string,
  options?: { forceAssign?: boolean },
) {
  const supabase = await createClient();

  // If not force-assigning, validate the assignment
  if (!options?.forceAssign) {
    // Get shift details
    const { data: shift } = await supabase.from("shifts").select("shift_date").eq("id", shiftId).single();

    // Get member travel dates from member_camp_years
    const currentYear = new Date().getFullYear();
    const { data: campYear } = await getCampYear(supabase, userId, currentYear);

    if (shift && campYear) {
      const validation = validateShiftAssignment(shift.shift_date, {
        arrival_date: campYear.arrival_date,
        departure_date: campYear.departure_date,
      });

      if (!validation.valid) {
        return { error: validation.error, conflictType: "availability" };
      }
    }
  }

  // Note: 'force_assigned' column added in migration 00036
  const insertData = {
    shift_id: shiftId,
    user_id: userId,
    signed_up_by_user_id: adminUserId,
    status: "confirmed",
    ...(options?.forceAssign ? { force_assigned: true } : {}),
  };
  const { error } = await supabase
    .from("shift_signups")
    .insert(insertData as typeof insertData & Record<string, unknown>);

  if (error) return { error: error.message };

  notifyMemberOfShiftAssignment(supabase, shiftId, userId);

  invalidate.adminShifts();
  track(adminUserId, EVENTS.SHIFT_ASSIGNMENT_CREATED, { shiftId, userId });
  return { success: true };
}

// Alias for backward compatibility
export const assignMemberToShift = assignUserToShift;

/**
 * Returns a list of members available for a specific shift date.
 * Filters out members who won't be on playa that day.
 * Includes dietary_restrictions for dietary filter per NotebookLM.
 * Includes shift_capabilities for role capability filter per NotebookLM.
 */
export async function getAvailableMembersForShift(shiftDate: string) {
  const supabase = await createClient();

  const currentYear = new Date().getFullYear();

  // Get all active members with dietary restrictions and shift capabilities
  // Note: shift_capabilities added in migration 00037. TypeScript types need regeneration.
  const { data: members, error } = (await supabase
    .from("profiles")
    .select("id, name, email, dietary_restrictions")
    .eq("status", "active")
    .in("role", ["member", "admin", "super_admin"])) as {
    data: Array<{
      id: string;
      name: string;
      email: string;
      dietary_restrictions: string[] | null;
      shift_capabilities?: string[] | null;
    }> | null;
    error: { message: string } | null;
  };

  if (error) {
    return { error: error.message };
  }

  // Fetch travel dates from member_camp_years for the current year
  const memberIds = (members || []).map((m) => m.id);
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", currentYear)
    .in("user_id", memberIds);

  const campYearMap = new Map(
    (campYears || []).map((cy) => [cy.user_id, { arrival_date: cy.arrival_date, departure_date: cy.departure_date }]),
  );

  // Filter members who are present on the shift date, merging travel dates
  const availableMembers = (members || [])
    .map((member) => {
      const dates = campYearMap.get(member.id);
      return {
        ...member,
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      };
    })
    .filter((member) => {
      const validation = validateShiftAssignment(shiftDate, {
        arrival_date: member.arrival_date,
        departure_date: member.departure_date,
      });
      return validation.valid;
    });

  return { members: availableMembers };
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

/**
 * Returns shelters with their occupants and per-member availability for a shift date.
 * Used by the "By Shelter" tab in the assign modal.
 */
export async function getAvailableSheltersForShift(shiftDate: string) {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get shelters with occupants for the current year
  const { data: shelters, error } = await supabase
    .from("shelters")
    .select(`
      id,
      name,
      shelter_type,
      shelter_assignments(
        user_id,
        profile:profiles!user_id(id, name, status)
      )
    `)
    .eq("year", year)
    .order("name");

  if (error) return { error: error.message };

  // Collect all user IDs from shelter assignments to fetch travel dates
  const allUserIds: string[] = [];
  for (const s of shelters || []) {
    for (const a of s.shelter_assignments || []) {
      if (a.user_id) allUserIds.push(a.user_id);
    }
  }

  // Fetch travel dates from member_camp_years for all occupants
  const { data: campYears } =
    allUserIds.length > 0
      ? await supabase
          .from("member_camp_years")
          .select("user_id, arrival_date, departure_date")
          .eq("year", year)
          .in("user_id", allUserIds)
      : { data: [] };

  const campYearMap = new Map(
    (campYears || []).map((cy) => [cy.user_id, { arrival_date: cy.arrival_date, departure_date: cy.departure_date }]),
  );

  // Transform into ShelterForShift[], validating each member's availability
  const result: ShelterForShift[] = (shelters || [])
    .map((s) => {
      const occupants = (s.shelter_assignments || [])
        .filter((a) => {
          const profile = a.profile as { status: string } | null;
          return profile?.status === "active";
        })
        .map((a) => {
          const profile = a.profile as {
            id: string;
            name: string | null;
          };
          const dates = campYearMap.get(a.user_id);
          const validation = validateShiftAssignment(shiftDate, {
            arrival_date: dates?.arrival_date ?? null,
            departure_date: dates?.departure_date ?? null,
          });
          return {
            id: profile.id,
            name: profile.name || "Unknown",
            available: validation.valid,
            reason: validation.valid ? undefined : validation.error,
          };
        });

      return {
        id: s.id,
        name: s.name || "Unnamed Shelter",
        shelter_type: s.shelter_type,
        members: occupants,
        allAvailable: occupants.length > 0 && occupants.every((m) => m.available),
        availableCount: occupants.filter((m) => m.available).length,
      };
    })
    .filter((s) => s.members.length > 0); // Only show shelters with occupants

  return { shelters: result };
}

/**
 * Assigns all occupants of a shelter to a shift.
 * Validates group availability unless forceAssign is true.
 */
export async function assignShelterToShift(
  shiftId: string,
  shelterId: string,
  adminUserId: string,
  options?: { forceAssign?: boolean },
) {
  const supabase = await createClient();

  const currentYear = new Date().getFullYear();

  // Get shelter occupants
  const { data: assignments, error: fetchError } = await supabase
    .from("shelter_assignments")
    .select("user_id, profile:profiles!user_id(id, status)")
    .eq("shelter_id", shelterId);

  if (fetchError) return { error: fetchError.message };

  const activeOccupants = (assignments || []).filter((a) => {
    const profile = a.profile as { status: string } | null;
    return profile?.status === "active";
  });

  if (activeOccupants.length === 0) {
    return { error: "No active members in this shelter" };
  }

  // Get shift date for validation
  const { data: shift } = await supabase.from("shifts").select("shift_date").eq("id", shiftId).single();

  if (!shift) return { error: "Shift not found" };

  // Fetch travel dates from member_camp_years for all occupants
  const occupantUserIds = activeOccupants.map((a) => a.user_id);
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", currentYear)
    .in("user_id", occupantUserIds);

  const campYearMap = new Map(
    (campYears || []).map((cy) => [cy.user_id, { arrival_date: cy.arrival_date, departure_date: cy.departure_date }]),
  );

  // Validate all occupants if not force-assigning
  if (!options?.forceAssign) {
    const unavailable: string[] = [];
    for (const a of activeOccupants) {
      const profile = a.profile as { id: string };
      const dates = campYearMap.get(a.user_id);
      const validation = validateShiftAssignment(shift.shift_date, {
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      });
      if (!validation.valid) {
        unavailable.push(profile.id);
      }
    }
    if (unavailable.length > 0) {
      return {
        error: `${unavailable.length} of ${activeOccupants.length} shelter members unavailable for this date`,
        conflictType: "shelter_availability",
        unavailableCount: unavailable.length,
      };
    }
  }

  // Assign each occupant (skip if already assigned)
  let assignedCount = 0;
  let skippedCount = 0;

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
      skippedCount++;
      continue;
    }

    const insertData = {
      shift_id: shiftId,
      user_id: userId,
      signed_up_by_user_id: adminUserId,
      status: "confirmed",
      ...(options?.forceAssign ? { force_assigned: true } : {}),
    };

    const { error: insertError } = await supabase
      .from("shift_signups")
      .insert(insertData as typeof insertData & Record<string, unknown>);

    if (insertError) {
      return { error: `Failed to assign member: ${insertError.message}` };
    }
    assignedCount++;
    notifyMemberOfShiftAssignment(supabase, shiftId, userId);
  }

  invalidate.adminShifts();
  return { success: true, assignedCount, skippedCount };
}

/**
 * Returns members who don't have any shift assignments for the current year.
 * Per NotebookLM: Unassigned Member Sidebar
 */
export async function getUnassignedMembers() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get all member IDs who have confirmed signups this year
  const { data: signups } = await supabase
    .from("shift_signups")
    .select(`
      user_id,
      shift:shifts!inner(year)
    `)
    .eq("status", "confirmed")
    .eq("shift.year", year);

  const assignedUserIds = new Set((signups || []).map((s) => s.user_id));

  // Get all active members (including super_admins)
  const { data: members, error } = await supabase
    .from("profiles")
    .select("id, name, dietary_restrictions, shift_capabilities")
    .eq("status", "active")
    .in("role", ["member", "admin", "super_admin"]);

  if (error) {
    return { error: error.message };
  }

  // Fetch travel dates from member_camp_years for the current year
  const memberIds = (members || []).map((m) => m.id);
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", year)
    .in("user_id", memberIds);

  const campYearMap = new Map(
    (campYears || []).map((cy) => [cy.user_id, { arrival_date: cy.arrival_date, departure_date: cy.departure_date }]),
  );

  // Filter to only unassigned members, merging travel dates
  const unassignedMembers = (members || [])
    .filter((m) => !assignedUserIds.has(m.id))
    .map((m) => {
      const dates = campYearMap.get(m.id);
      return {
        ...m,
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      };
    });

  return { members: unassignedMembers };
}

/**
 * Returns members who share the same shelter with anyone already signed up for a shift.
 * Encourages shelter-mates to work together on shifts.
 */
export async function getShelterMatesForShift(shiftId: string) {
  const supabase = await createClient();

  // Get users already signed up for this shift
  const { data: existingSignups } = await supabase
    .from("shift_signups")
    .select("user_id")
    .eq("shift_id", shiftId)
    .in("status", ["signed_up", "confirmed"]);

  if (!existingSignups || existingSignups.length === 0) {
    return { shelterMates: [], signedUpUserIds: [] };
  }

  const signedUpUserIds = existingSignups.map((s) => s.user_id);

  // Get shelters for signed-up users
  const { data: signedUpShelters } = await supabase
    .from("shelter_assignments")
    .select("shelter_id")
    .in("user_id", signedUpUserIds);

  if (!signedUpShelters || signedUpShelters.length === 0) {
    return { shelterMates: [], signedUpUserIds };
  }

  const shelterIds = [...new Set(signedUpShelters.map((s) => s.shelter_id))];

  // Get all other members in those same shelters
  const { data: shelterMates } = await supabase
    .from("shelter_assignments")
    .select(`
      user_id,
      shelter:shelters!shelter_id(id, name),
      profile:profiles!user_id(id, name, email, status)
    `)
    .in("shelter_id", shelterIds)
    .not("user_id", "in", `(${signedUpUserIds.join(",")})`);

  const result: Array<{
    user_id: string;
    profile: { id: string; name: string; email: string; status: string } | null;
    shelter_name: string;
  }> = [];

  shelterMates?.forEach((sm) => {
    const profile = sm.profile as { id: string; name: string; email: string; status: string } | null;
    if (profile?.status === "active") {
      result.push({
        user_id: sm.user_id,
        profile,
        shelter_name: (sm.shelter as { name: string })?.name || "Unknown",
      });
    }
  });

  return {
    shelterMates: result,
    signedUpUserIds,
  };
}

export async function removeShiftSignup(signupId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("shift_signups").delete().eq("id", signupId);

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

// Waffle roles + camp infrastructure roles
export type ShiftRole =
  | "lead"
  | "grill_master"
  | "batter_maker"
  | "fluffer"
  | "volunteer"
  | "water"
  | "pump_trucks"
  | "placement"
  | "power_hookup"
  | "burn_barrel"
  | "compost_recycling";

export async function updateSignupRole(signupId: string, role: ShiftRole) {
  const supabase = await createClient();

  // Note: 'role' column added in migration 00033. TypeScript types need regeneration after migration.
  const { error } = await supabase
    .from("shift_signups")
    .update({ role } as Record<string, unknown>)
    .eq("id", signupId);

  if (error) return { error: error.message };

  invalidate.adminShifts();
  return { success: true };
}

/**
 * Clear all shifts for a specific date.
 * Per NotebookLM: Bulk Edit - clear day
 */
export async function clearShiftsForDate(date: string) {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get all shifts on this date
  const { data: shifts, error: fetchError } = await supabase
    .from("shifts")
    .select("id")
    .eq("shift_date", date)
    .eq("year", year);

  if (fetchError) return { error: fetchError.message };

  if (!shifts || shifts.length === 0) {
    return { success: true, deletedCount: 0 };
  }

  // Delete each shift (deleteShift handles signups internally)
  let deletedCount = 0;
  for (const shift of shifts) {
    const result = await deleteShift(shift.id);
    if (result.success) {
      deletedCount++;
    }
  }

  return { success: true, deletedCount };
}

/**
 * Copy all shifts from one date to another.
 * Per NotebookLM: Bulk Edit - copy day structure
 */
export async function copyShiftDay(sourceDate: string, targetDate: string) {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get all shifts from source date
  const { data: sourceShifts, error: fetchError } = await supabase
    .from("shifts")
    .select("shift_type_id, start_time, end_time, max_slots, notes")
    .eq("shift_date", sourceDate)
    .eq("year", year);

  if (fetchError) return { error: fetchError.message };

  if (!sourceShifts || sourceShifts.length === 0) {
    return { error: "No shifts found on source date" };
  }

  // Create copies on target date
  const newShifts = sourceShifts.map((s) => ({
    shift_type_id: s.shift_type_id,
    shift_date: targetDate,
    start_time: s.start_time,
    end_time: s.end_time,
    max_slots: s.max_slots,
    notes: s.notes,
    year,
  }));

  const { error: insertError } = await supabase.from("shifts").insert(newShifts);

  if (insertError) return { error: insertError.message };

  invalidate.adminShifts();
  return { success: true, copiedCount: newShifts.length };
}

/**
 * Publish shift assignments by sending email notifications to all members with confirmed signups.
 * Per NotebookLM: Publish/Notify button
 */
export async function publishShiftAssignments() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get all shifts with confirmed signups and member details
  const { data: shifts, error } = await supabase
    .from("shifts")
    .select(`
      id,
      shift_date,
      start_time,
      end_time,
      shift_type:shift_types(name),
      shift_signups(
        user_id,
        status,
        role,
        profile:profiles!shift_signups_user_id_fkey(name, email)
      )
    `)
    .eq("year", year);

  if (error) return { error: error.message };

  if (!shifts || shifts.length === 0) {
    return { error: "No confirmed shift assignments to notify" };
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
    return { error: "No confirmed shift assignments to notify" };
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

  // Send bulk emails
  const result = await sendBulkEmails(emails, "shift_assignment_notification");

  // Fire-and-forget push for each member
  for (const member of memberShifts.values()) {
    sendPush({
      userIds: [member.userId],
      title: "Shift Assignments Published",
      body: "Your shift assignments are available",
      category: "shift_assignment_notification",
    }).catch(pushNoop);
  }

  return {
    success: true,
    notificationsSent: result.succeeded,
    notificationsFailed: result.failed,
    totalMembers: memberShifts.size,
  };
}

// Types for the roster view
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

/**
 * Fetches all active members grouped by shelter with shift quota status.
 * Used by the Roster tab for batch shift assignment.
 */
export async function fetchRosterWithQuotas(): Promise<{ roster?: RosterShelter[]; error?: string }> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch members with their shelter assignments and shift signups for the current year
  // Note: using maybeSingle/etc patterns would be cleaner but for deep relations select syntax is compact
  const { data: members, error } = await supabase
    .from("profiles")
    .select(`
      id,
      name,
      shelter_assignment:shelter_assignments(
        shelter:shelters!shelter_id(
          id,
          name
        )
      ),
      shift_signups!shift_signups_user_id_fkey(
        status,
        shift:shifts!inner(
          year,
          shift_type:shift_types(name)
        )
      )
    `)
    .eq("status", "active")
    .in("role", ["member", "admin", "super_admin"]);

  if (error) return { error: error.message };

  // Fetch travel dates from member_camp_years for all members
  const memberIds = (members || []).map((m) => m.id);
  const { data: campYears } =
    memberIds.length > 0
      ? await supabase
          .from("member_camp_years")
          .select("user_id, arrival_date, departure_date")
          .eq("year", year)
          .in("user_id", memberIds)
      : { data: [] };

  const campYearMap = new Map(
    (campYears || []).map((cy) => [cy.user_id, { arrival_date: cy.arrival_date, departure_date: cy.departure_date }]),
  );

  // Build shelter → member hierarchy
  const shelterMap = new Map<string | null, { shelterName: string | null; members: RosterMember[] }>();

  // Helper type for the complex join result
  type MemberWithRelations = {
    id: string;
    name: string | null;
    shelter_assignment:
      | {
          shelter: {
            id: string;
            name: string;
          } | null;
        }[]
      | {
          shelter: {
            id: string;
            name: string;
          } | null;
        }
      | null;
    shift_signups: {
      status: string;
      shift: {
        year: number;
        shift_type: { name: string } | null;
      } | null;
    }[];
  };

  for (const rawMember of members || []) {
    const member = rawMember as unknown as MemberWithRelations;

    // Extract shelter from the first shelter assignment (members typically have one)
    const assignment = Array.isArray(member.shelter_assignment)
      ? member.shelter_assignment[0]
      : member.shelter_assignment;
    const shelter = assignment?.shelter || null;

    const shelterId = shelter?.id ?? null;
    const shelterName = shelter?.name ?? null;

    // Calculate quota from this year's confirmed signups
    const yearSignups = (member.shift_signups || [])
      .filter((s) => s.status === "confirmed" && s.shift?.year === year)
      .map((s) => ({
        shift_type_name: s.shift?.shift_type?.name || "",
        status: "confirmed",
      }));

    const quota = getMemberShiftQuotaStatus(yearSignups);

    const dates = campYearMap.get(member.id);
    const rosterMember: RosterMember = {
      id: member.id,
      name: member.name || "Unknown",
      arrival_date: dates?.arrival_date ?? null,
      departure_date: dates?.departure_date ?? null,
      quota,
    };

    // Insert into shelter map
    let shelterEntry = shelterMap.get(shelterId);
    if (!shelterEntry) {
      shelterEntry = { shelterName, members: [] };
      shelterMap.set(shelterId, shelterEntry);
    }
    shelterEntry.members.push(rosterMember);
  }

  // Convert map to sorted array, named shelters first, null last
  const roster: RosterShelter[] = [...shelterMap.entries()]
    .sort((a, b) => {
      if (a[0] === null) return 1;
      if (b[0] === null) return -1;
      return (a[1].shelterName || "").localeCompare(b[1].shelterName || "");
    })
    .map(([sId, s]) => ({
      shelterId: sId,
      shelterName: s.shelterName,
      members: s.members.sort((a, b) => a.name.localeCompare(b.name)),
    }));

  return { roster };
}
