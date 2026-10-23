import type { MemberSelfProfilePatch } from "@playaos/api-client";

import type { Profile } from "@/app/(portal)/member/profile/profile.types";
import { buildCampYearPayload, buildProfileUpdatePayload } from "@/app/(portal)/member/profile/profile-form.helpers";
import type { ProfileFormData } from "@/app/(portal)/member/profile/profile-form.schema";
import { isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { ActionError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";
import { type AttendanceResponse, getYearsAttended, upsertCampYear } from "@/lib/queries/camp-years";
import { restrictToEligibleReferrers } from "@/lib/queries/profiles";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/types/database";

export async function updateSelfProfileLegacy(userId: string, data: ProfileFormData, currentYear: number) {
  const supabase = await createClient();
  // Fetch old profile and camp year to detect logistics field changes
  const [{ data: oldProfile, error: oldProfileError }, { data: oldCampYear, error: oldCampYearError }] =
    await Promise.all([
      getProfileById(supabase, userId, PROFILE_FIELDS.full),
      supabase.from("member_camp_years").select("*").eq("user_id", userId).eq("year", currentYear).maybeSingle(),
    ]);
  if (oldProfileError) {
    logError(oldProfileError, { action: "updateProfile.preFetch.profile", extra: { userId: userId } });
  }
  if (oldCampYearError) {
    logError(oldCampYearError, { action: "updateProfile.preFetch.campYear", extra: { userId: userId } });
  }

  // Write profile-only fields and year-scoped fields in parallel
  const [profileResult, campYearResult] = await Promise.all([
    supabase.from("profiles").update(buildProfileUpdatePayload(data)).eq("id", userId),
    upsertCampYear(supabase, userId, currentYear, buildCampYearPayload(data)),
  ]);

  const error = profileResult.error || campYearResult.error;
  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  // Detect logistics field changes and notify admins
  if (oldProfile) {
    const old = { ...oldProfile, ...oldCampYear } as Record<string, unknown>;
    const logisticsFields = [
      { key: "arrival_date", label: "Arrival date" },
      { key: "arrival_time", label: "Arrival time" },
      { key: "departure_date", label: "Departure date" },
      { key: "departure_time", label: "Departure time" },
      { key: "is_build_week", label: "Build week" },
      { key: "build_arrival_date", label: "Build week arrival date" },
      { key: "is_strike", label: "Strike" },
      { key: "transport_mode", label: "Transport mode" },
      { key: "burner_bus_arrival_date", label: "Burner Bus arrival date" },
      { key: "burner_bus_arrival_time", label: "Burner Bus arrival time" },
      { key: "burner_air_arrival_date", label: "Burner Air arrival date" },
      { key: "burner_air_arrival_time", label: "Burner Air arrival time" },
      { key: "burner_air_departure_date", label: "Burner Air departure date" },
      { key: "burner_air_departure_time", label: "Burner Air departure time" },
      { key: "private_plane_arrival_date", label: "Private Plane arrival date" },
      { key: "private_plane_arrival_time", label: "Private Plane arrival time" },
      { key: "private_plane_departure_date", label: "Private Plane departure date" },
      { key: "private_plane_departure_time", label: "Private Plane departure time" },
      { key: "departure_transport_mode", label: "Departure transport mode" },
      { key: "burner_bus_departure_date", label: "Burner Bus departure date" },
      { key: "burner_bus_departure_time", label: "Burner Bus departure time" },
    ] as const;

    const changes: string[] = [];
    const updated = data as Record<string, unknown>;
    for (const { key, label } of logisticsFields) {
      const oldVal = old[key] ?? null;
      const newVal = updated[key] ?? null;
      // Normalize falsy values to null for comparison
      const normalizedOld = oldVal === false || oldVal === "" ? null : oldVal;
      const normalizedNew = newVal === false || newVal === "" ? null : newVal;
      if (String(normalizedOld) !== String(normalizedNew)) {
        changes.push(`${label}: ${normalizedOld || "not set"} → ${normalizedNew || "not set"}`);
      }
    }

    if (changes.length > 0) {
      notifyAdminsOfMemberChange({
        memberName: `${data.first_name} ${data.last_name}`,
        memberId: userId,
        changeType: "Travel Details",
        changeDetails: changes,
      });
    }
  }
}

export async function getSelfProfileLegacy(): Promise<Profile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const currentYear = new Date().getFullYear();
  const [profileResult, campYearResult] = await Promise.all([
    getProfileById(supabase, user.id, PROFILE_FIELDS.full),
    supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
  ]);

  if (profileResult.error) {
    logError(profileResult.error, { action: "getProfile.profile", extra: { userId: user.id } });
    return null;
  }
  if (campYearResult.error) {
    logError(campYearResult.error, { action: "getProfile.campYear", extra: { userId: user.id } });
  }

  const profile = profileResult.data;
  const campYear = campYearResult.data ?? null;

  if (!profile) return null;

  let yearsAttended: number[] = [];
  try {
    yearsAttended = await getYearsAttended(supabase, user.id);
  } catch (err) {
    logError(err, { action: "getProfile.yearsAttended", extra: { userId: user.id } });
  }

  const rawResponse = (campYear as { attendance_response?: string | null } | null)?.attendance_response ?? null;
  const attendanceResponse: AttendanceResponse | null =
    rawResponse !== null && isValidAttendanceResponse(rawResponse) ? rawResponse : null;
  if (rawResponse !== null && !isValidAttendanceResponse(rawResponse)) {
    logError(new Error(`Unexpected attendance_response: ${rawResponse}`), { action: "getProfile" });
  }

  return {
    ...profile,
    ...campYear,
    attendance_response: attendanceResponse,
    is_attending_this_year: attendanceResponse === "attending",
    years_attended: yearsAttended,
  };
}

export async function searchReferrersLegacy(query: string) {
  if (query.length < 2) return [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profiles } = await restrictToEligibleReferrers(supabase.from("profiles").select("id, name"))
    .ilike("name", `%${query}%`)
    .neq("id", user?.id || "") // Exclude self
    .limit(5);

  return (
    profiles?.map((p) => ({
      id: p.id,
      displayName: p.name || "Unknown",
      fullName: p.name,
    })) || []
  );
}

export async function getReferrerLegacy(userId: string) {
  if (!userId) return null;

  const supabase = await createClient();
  const { data: profile } = await getProfileById(supabase, userId, "id, name");

  if (!profile) return null;

  return { id: profile.id, displayName: profile.name || "Unknown", fullName: profile.name };
}

export async function patchSelfProfileLegacy(userId: string, input: MemberSelfProfilePatch) {
  const supabase = createServiceClient();
  if (input.profile && Object.keys(input.profile).length) {
    const profile: TablesUpdate<"profiles"> = {
      first_name: input.profile.firstName,
      last_name: input.profile.lastName,
      phone: input.profile.phone,
      emergency_contact: input.profile.emergencyContact,
      emergency_contact_name: input.profile.emergencyContactName,
      emergency_contact_relationship: input.profile.emergencyContactRelationship,
      emergency_contact_phone: input.profile.emergencyContactPhone,
      birthday: input.profile.birthday,
      playa_name: input.profile.playaName,
      bio: input.profile.bio,
      home_city: input.profile.homeCity,
      other_allergies: input.profile.otherAllergies,
      dietary_restrictions: input.profile.dietaryRestrictions,
      team_interests: input.profile.teamInterests,
      has_epipen: input.profile.hasEpipen,
      tshirt_size: input.profile.tshirtSize,
      referred_by_user_id: input.profile.referredByUserId,
      social_media: input.profile.socialMedia,
      show_socials_in_directory: input.profile.showSocialsInDirectory,
      directory_name_display: input.profile.directoryNameDisplay,
    };
    const { error } = await supabase.from("profiles").update(profile).eq("id", userId);
    if (error) throw error;
  }
  if (input.campYear && Object.keys(input.campYear).length) {
    const campYear: TablesUpdate<"member_camp_years"> = {
      arrival_date: input.campYear.arrivalDate,
      departure_date: input.campYear.departureDate,
      build_arrival_date: input.campYear.buildArrivalDate,
      burner_bus_arrival_date: input.campYear.burnerBusArrivalDate,
      burner_bus_departure_date: input.campYear.burnerBusDepartureDate,
      burner_air_arrival_date: input.campYear.burnerAirArrivalDate,
      burner_air_departure_date: input.campYear.burnerAirDepartureDate,
      private_plane_arrival_date: input.campYear.privatePlaneArrivalDate,
      private_plane_departure_date: input.campYear.privatePlaneDepartureDate,
      burner_bus_arrival_time: input.campYear.burnerBusArrivalTime,
      burner_bus_departure_time: input.campYear.burnerBusDepartureTime,
      burner_air_arrival_time: input.campYear.burnerAirArrivalTime,
      burner_air_departure_time: input.campYear.burnerAirDepartureTime,
      private_plane_arrival_time: input.campYear.privatePlaneArrivalTime,
      private_plane_departure_time: input.campYear.privatePlaneDepartureTime,
      arrival_time: input.campYear.arrivalTime,
      departure_time: input.campYear.departureTime,
      transport_mode: input.campYear.transportMode,
      departure_transport_mode: input.campYear.departureTransportMode,
      is_build_week: input.campYear.isBuildWeek,
      is_strike: input.campYear.isStrike,
      wants_bike_rental: input.campYear.wantsBikeRental,
      attendance_response: input.campYear.attendanceResponse,
      container_service: input.campYear.containerService,
      container_item_count: input.campYear.containerItemCount,
      container_shipping_notes: input.campYear.containerShippingNotes,
      bike_type_preference: input.campYear.bikeTypePreference,
      cook_or_clean_preference: input.campYear.cookOrCleanPreference,
    };
    const { error } = await upsertCampYear(supabase, userId, input.year ?? new Date().getFullYear(), campYear);
    if (error) throw error;
  }
}
