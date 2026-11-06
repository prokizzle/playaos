import type { SupabaseClient } from "@supabase/supabase-js";

import { getMemberShiftQuotaStatus, validateShiftAssignment } from "@/app/(portal)/admin/shifts/utils";
import { createClient } from "@/lib/supabase/server";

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

export async function getAvailableMembersForShift(shiftDate: string) {
  const supabase = await createClient();

  // Travel dates for the shift's own year: data, never the clock (ADR-132).
  const currentYear = Number(shiftDate.slice(0, 4));

  // Get all active members with dietary restrictions and shift capabilities
  // Note: shift_capabilities added in migration 00037. TypeScript types need regeneration.
  const { data: members, error } = (await supabase
    .from("profiles")
    .select("id, name, email, dietary_restrictions")
    .eq("status", "active")
    .in("role", ["member", "admin"])) as {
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
  const { campYearMap, error: campYearError } = await fetchTravelDateMap(supabase, memberIds, currentYear);
  if (campYearError) {
    return { error: campYearError };
  }

  // Filter members who are present on the shift date, merging travel dates
  const availableMembers = (members || [])
    .map((member) => {
      const dates = getTravelDates(campYearMap, member.id);
      return {
        ...member,
        arrival_date: dates.arrival_date,
        departure_date: dates.departure_date,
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

export async function getAvailableSheltersForShift(shiftDate: string) {
  const supabase = await createClient();
  // Shelters of the shift's own year: data, never the clock (ADR-132).
  const year = Number(shiftDate.slice(0, 4));

  // Get shelters with occupants for the current year
  const { data: shelters, error } = await supabase
    .from("shelters")
    .select(`
      id,
      name,
      shelter_type,
      shelter_assignments(
        user_id,
        profile:profiles!shelter_assignments_user_id_fkey(id, name, status)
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
  const { campYearMap, error: campYearError } = await fetchTravelDateMap(supabase, allUserIds, year, {
    skipWhenEmpty: true,
  });
  if (campYearError) {
    return { error: campYearError };
  }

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
          const dates = getTravelDates(campYearMap, a.user_id);
          const validation = validateShiftAssignment(shiftDate, {
            arrival_date: dates.arrival_date,
            departure_date: dates.departure_date,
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

/** `year` is the admin page's bound year, never the clock (ADR-132). */
export async function getUnassignedMembers(year: number) {
  const supabase = await createClient();

  // Get all member IDs who have confirmed signups this year
  const { data: signups } = await supabase
    .from("shift_signups")
    .select(`
      user_id,
      shift:shifts!shift_signups_shift_id_fkey!inner(year)
    `)
    .eq("status", "confirmed")
    .eq("shift.year", year);

  const assignedUserIds = new Set((signups || []).map((s) => s.user_id));

  // Get all active members (including admins)
  const { data: members, error } = await supabase
    .from("profiles")
    .select("id, name, dietary_restrictions, shift_capabilities")
    .eq("status", "active")
    .in("role", ["member", "admin"]);

  if (error) {
    return { error: error.message };
  }

  // Fetch travel dates from member_camp_years for the current year
  const memberIds = (members || []).map((m) => m.id);
  const { campYearMap, error: campYearError } = await fetchTravelDateMap(supabase, memberIds, year);
  if (campYearError) {
    return { error: campYearError };
  }

  // Filter to only unassigned members, merging travel dates
  const unassignedMembers = (members || [])
    .filter((m) => !assignedUserIds.has(m.id))
    .map((m) => {
      const dates = getTravelDates(campYearMap, m.id);
      return {
        ...m,
        arrival_date: dates.arrival_date,
        departure_date: dates.departure_date,
      };
    });

  return { members: unassignedMembers };
}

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

/** `year` is the admin page's bound year, never the clock (ADR-132). */
export async function fetchRosterWithQuotas(year: number): Promise<{ roster?: RosterShelter[]; error?: string }> {
  const supabase = await createClient();

  // Fetch members with their shelter assignments and shift signups for the current year
  const { data: members, error } = await supabase
    .from("profiles")
    .select(`
      id,
      name,
      shelter_assignment:shelter_assignments!shelter_assignments_user_id_fkey(
        shelter:shelters!shelter_id(
          id,
          name
        )
      ),
      shift_signups!shift_signups_user_id_fkey(
        status,
        shift:shifts!shift_signups_shift_id_fkey!inner(
          year,
          shift_type:shift_types(name)
        )
      )
    `)
    .eq("status", "active")
    .in("role", ["member", "admin"]);

  if (error) return { error: error.message };

  // Fetch travel dates from member_camp_years for all members
  const memberIds = (members || []).map((m) => m.id);
  const { campYearMap, error: campYearError } = await fetchTravelDateMap(supabase, memberIds, year, {
    skipWhenEmpty: true,
  });
  if (campYearError) {
    return { error: campYearError };
  }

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

    const dates = getTravelDates(campYearMap, member.id);
    const rosterMember: RosterMember = {
      id: member.id,
      name: member.name || "Unknown",
      arrival_date: dates.arrival_date,
      departure_date: dates.departure_date,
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
