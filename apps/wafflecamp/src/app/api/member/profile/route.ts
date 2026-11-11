import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { apiClientErrorResponse } from "@/lib/playaos/api-client-error-response";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { toMobileProfile } from "@/lib/playaos/domains/mobile-profile";
import { fromApiSelfProfile } from "@/lib/playaos/domains/self-profile";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries";
import { upsertCampYear } from "@/lib/queries/camp-years";
import type { TablesUpdate } from "@/types/database";

type ProfileUpdate = Omit<TablesUpdate<"profiles">, "name">;

const splitProfileName = (name: string): { firstName: string; lastName: string } => {
  const parts = name.trim().split(/\s+/);
  return {
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
  };
};

/** The legacy backend has no events, so an event-scoped profile call is refused, never dropped. */
const LEGACY_EVENT_MESSAGE = "This camp's profile is not organised by event; send no eventId";
const eventIdSchema = z.string().uuid("Invalid eventId").optional();

/** The events a 409 EVENT_REQUIRED lists, passed on as-is once their shape checks out. */
const eventCandidatesSchema = z.object({
  candidates: z.array(
    z
      .object({ id: z.string(), name: z.string(), startDate: z.string().nullable(), endDate: z.string().nullable() })
      .passthrough(),
  ),
});

/** True for the API's 409 EVENT_REQUIRED: the camp year has several events. */
function isEventRequired(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError && error.status === 409 && error.code === "EVENT_REQUIRED";
}

function eventCandidates(error: ApiClientError) {
  const parsed = eventCandidatesSchema.safeParse(error.details);
  return parsed.success ? parsed.data.candidates : [];
}

const updateProfileSchema = z.object({
  expectedProfileId: z.string().min(1).optional(),
  expectedBackend: z.enum(["legacy", "playaos"]).optional(),
  year: z.number().int().min(1900).max(9999).optional(),
  /**
   * The event the travel fields write (ADR-132, playa-0i3qp.11.4.7). PlayaOS validates it: a
   * member's draft or an event that disagrees with `year` is 404, an archived event 403.
   */
  eventId: eventIdSchema,
  yearsAttended: z
    .array(z.number().int().min(1900).max(9999))
    .max(150)
    .refine((years) => new Set(years).size === years.length, "Attendance years must be unique")
    .refine(
      (years) => years.every((year) => year <= new Date().getUTCFullYear()),
      "Attendance history cannot include future years",
    )
    .optional(),
  firstName: z.string().trim().min(1).max(200).optional(),
  lastName: z.string().trim().max(200).optional(),
  playaName: z.string().max(50).nullable().optional(),
  homeCity: z.string().max(200).nullable().optional(),
  socialMedia: z
    .object({
      instagram: z.string().max(1000).nullable().optional(),
      twitter: z.string().max(1000).nullable().optional(),
      tiktok: z.string().max(1000).nullable().optional(),
      facebook: z.string().max(1000).nullable().optional(),
    })
    .strict()
    .nullable()
    .optional(),
  showSocialsInDirectory: z.boolean().optional(),
  directoryNameDisplay: z.enum(["name", "playa_name", "both"]).optional(),
  teamInterests: z.array(z.string().max(200)).max(100).optional(),
  attendanceResponse: z.enum(["attending", "not_attending", "undecided"]).optional(),
  arrivalTime: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
  departureTime: z.enum(["morning", "afternoon", "evening"]).nullable().optional(),
  departureTransportMode: z
    .enum([
      "driving",
      "flying",
      "personal_vehicle",
      "rv",
      "burner_air",
      "private_plane",
      "burner_bus",
      "rideshare",
      "other",
    ])
    .nullable()
    .optional(),
  burnerBusDepartureDate: z.string().date().nullable().optional(),
  burnerBusDepartureTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),
  burnerAirArrivalDate: z.string().date().nullable().optional(),
  burnerAirArrivalTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),
  burnerAirDepartureDate: z.string().date().nullable().optional(),
  burnerAirDepartureTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),
  privatePlaneArrivalDate: z.string().date().nullable().optional(),
  privatePlaneArrivalTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),
  privatePlaneDepartureDate: z.string().date().nullable().optional(),
  privatePlaneDepartureTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
    .nullable()
    .optional(),

  name: z.string().trim().min(2, "Name must be at least 2 characters").optional(),
  phone: z.string().optional().nullable(),
  birthday: z
    .string()
    .date("Birthday must be YYYY-MM-DD format")
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform((v) => (v === "" ? null : v)),
  bio: z.string().optional().nullable(),
  // Legacy emergency contact (deprecated)
  emergencyContact: z.string().optional().nullable(),
  // New structured emergency contact fields
  emergencyContactName: z.string().optional().nullable(),
  emergencyContactRelationship: z.string().optional().nullable(),
  emergencyContactPhone: z.string().optional().nullable(),
  // Attendance dates
  arrivalDate: z.string().optional().nullable(),
  departureDate: z.string().optional().nullable(),
  isBuildWeek: z.boolean().optional(),
  buildArrivalDate: z.string().optional().nullable(),
  isStrike: z.boolean().optional(),
  // Transport
  transportMode: z
    .enum([
      "driving",
      "flying",
      "personal_vehicle",
      "rv",
      "burner_air",
      "private_plane",
      "burner_bus",
      "rideshare",
      "other",
    ])
    .optional()
    .nullable(),
  burnerBusArrivalDate: z.string().optional().nullable(),
  burnerBusArrivalTime: z.string().optional().nullable(),
  // Container shipping
  containerService: z.string().optional().nullable(),
  containerItemCount: z.number().optional().nullable(),
  otherAllergies: z.string().optional().nullable(),
  containerShippingNotes: z.string().optional().nullable(),
  // Bike rental
  wantsBikeRental: z.boolean().optional(),
  bikeTypePreference: z.enum(["ebike", "pedal"]).optional().nullable(),
  // Food & gear
  dietaryRestrictions: z.array(z.string()).optional(),
  hasEpipen: z.boolean().optional(),
  tshirtSize: z.string().optional().nullable(),
  cookOrCleanPreference: z.enum(["cook", "clean", "no_preference"]).optional().nullable(),
});

/**
 * GET /api/member/profile
 * Returns the full profile for the authenticated member.
 */
export async function GET(request: NextRequest) {
  const eventId = eventIdSchema.safeParse(new URL(request.url).searchParams.get("eventId") ?? undefined);
  if (!eventId.success) return apiError(eventId.error.issues[0].message, 400);
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (!playaosAuth && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    if (resolveBackend("members") === "playaos") {
      const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");
      if (eventId.data !== undefined) {
        // One event's travel state. Its year is the event's own camp-year row, or null when the
        // member has no participation in it; never the active year standing in for it.
        const details = await domains.members.getSelfProfileDetails(undefined, eventId.data);
        return apiSuccess({
          ...toMobileProfile(fromApiSelfProfile(details)),
          profileYear: details.campYear?.year ?? null,
          profileEventId: details.eventId,
          profileBackend: "playaos",
          profileWriteVersion: 1,
        });
      }
      const profileYear = await domains.members.getSelfProfileYear();
      const profile = await domains.members.getSelfProfile(user.id, profileYear).catch(async (error: unknown) => {
        if (!isEventRequired(error)) throw error;
        // A year with several events has no annual answer (playa-0i3qp.11.4.19): read the profile
        // alone and list the events, so the app gates on the profile and asks for attendance per event.
        return { profileOnly: await domains.members.getSelfProfileOnly(), candidates: eventCandidates(error) };
      });
      if (profile && "profileOnly" in profile)
        return apiSuccess({
          ...toMobileProfile(fromApiSelfProfile(profile.profileOnly)),
          profileYear: null,
          profileScope: "profile",
          profileEventCandidates: profile.candidates,
          profileBackend: "playaos",
          profileWriteVersion: 1,
        });
      if (!profile) return apiError("Profile not found", 404);
      return apiSuccess({
        ...toMobileProfile(profile),
        profileYear,
        profileBackend: "playaos",
        profileWriteVersion: 1,
      });
    }
    if (eventId.data !== undefined) return apiError(LEGACY_EVENT_MESSAGE, 400);
    if (!supabase) return apiError("Unauthorized", 401);
    const currentYear = new Date().getFullYear();
    const [{ data: profile, error: profileError }, { data: campYear, error: campYearError }, history] =
      await Promise.all([
        getProfileById(supabase, user.id, PROFILE_FIELDS.full),
        supabase.from("member_camp_years").select("*").eq("user_id", user.id).eq("year", currentYear).maybeSingle(),
        supabase.from("member_camp_years").select("year, attendance_response").eq("user_id", user.id).order("year"),
      ]);

    if (profileError || !profile) {
      return apiError("Profile not found", 404);
    }

    if (campYearError) return apiError("Failed to fetch annual profile", 500);
    if (history.error) return apiError("Failed to fetch attendance history", 500);
    // Old history inserts carried no response; retain those until explicitly deselected.
    const yearsAttended = (history.data ?? [])
      .filter((row) => row.attendance_response !== "not_attending" && row.year <= new Date().getUTCFullYear())
      .map((row) => row.year);

    // Transform to camelCase for mobile consumption
    return apiSuccess({
      profileYear: currentYear,
      profileBackend: "legacy",
      profileWriteVersion: 1,
      id: profile.id,
      name: profile.name,
      firstName: profile.first_name ?? null,
      lastName: profile.last_name ?? null,
      playaName: profile.playa_name ?? null,
      homeCity: profile.home_city ?? null,
      socialMedia: profile.social_media ?? null,
      showSocialsInDirectory: profile.show_socials_in_directory ?? null,
      directoryNameDisplay: profile.directory_name_display ?? null,
      teamInterests: profile.team_interests ?? null,

      email: profile.email,
      phone: profile.phone,
      birthday: profile.birthday,
      bio: profile.bio,
      role: profile.role,
      status: profile.status,
      profilePhotoUrl: profile.profile_photo_path,
      referralCode: profile.referral_code,
      isAttendingThisYear: campYear?.attendance_response === "attending",
      createdAt: profile.created_at,
      // Emergency contact (legacy + new structured fields)
      emergencyContact: profile.emergency_contact,
      emergencyContactName: profile.emergency_contact_name,
      emergencyContactRelationship: profile.emergency_contact_relationship,
      emergencyContactPhone: profile.emergency_contact_phone,
      // Attendance dates
      attendanceResponse: campYear?.attendance_response ?? null,
      arrivalTime: campYear?.arrival_time ?? null,
      departureTime: campYear?.departure_time ?? null,
      departureTransportMode: campYear?.departure_transport_mode ?? null,
      burnerBusDepartureDate: campYear?.burner_bus_departure_date ?? null,
      burnerBusDepartureTime: campYear?.burner_bus_departure_time ?? null,
      burnerAirArrivalDate: campYear?.burner_air_arrival_date ?? null,
      burnerAirArrivalTime: campYear?.burner_air_arrival_time ?? null,
      burnerAirDepartureDate: campYear?.burner_air_departure_date ?? null,
      burnerAirDepartureTime: campYear?.burner_air_departure_time ?? null,
      privatePlaneArrivalDate: campYear?.private_plane_arrival_date ?? null,
      privatePlaneArrivalTime: campYear?.private_plane_arrival_time ?? null,
      privatePlaneDepartureDate: campYear?.private_plane_departure_date ?? null,
      privatePlaneDepartureTime: campYear?.private_plane_departure_time ?? null,
      arrivalDate: campYear?.arrival_date ?? null,
      departureDate: campYear?.departure_date ?? null,
      isBuildWeek: campYear?.is_build_week ?? null,
      buildArrivalDate: campYear?.build_arrival_date ?? null,
      isStrike: campYear?.is_strike ?? null,
      // Transport
      transportMode: campYear?.transport_mode ?? null,
      burnerBusArrivalDate: campYear?.burner_bus_arrival_date ?? null,
      burnerBusArrivalTime: campYear?.burner_bus_arrival_time ?? null,
      // Container shipping
      containerService: campYear?.container_service ?? null,
      containerItemCount: campYear?.container_item_count ?? null,
      containerShippingNotes: campYear?.container_shipping_notes ?? null,
      // Bike rental
      wantsBikeRental: campYear?.wants_bike_rental ?? null,
      bikeTypePreference: campYear?.bike_type_preference ?? null,
      // Food & gear
      dietaryRestrictions: profile.dietary_restrictions,
      otherAllergies: (profile as Record<string, unknown>).other_allergies as string | null,
      hasEpipen: profile.has_epipen,
      tshirtSize: profile.tshirt_size,
      cookOrCleanPreference: campYear?.cook_or_clean_preference ?? null,
      // Experience
      yearJoined: profile.year_joined,
      yearsAttended,
      is747Alumni: profile.is_747_alumni,
      // Admin fields
      adminTitle: null, // column dropped; kept for API compatibility
      adminRoles: profile.admin_roles,
      shiftCapabilities: profile.shift_capabilities,
      // Tickets
      ticketStatus: campYear?.ticket_status ?? null,
      ticketConfirmationNumber: campYear?.ticket_confirmation_number ?? null,
      ticketNotes: campYear?.ticket_notes ?? null,
      hasWillCallTicket: campYear?.has_will_call_ticket ?? null,
    });
  } catch (error) {
    logError(error, { action: "member/profile" });
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    return apiError("Failed to fetch profile", 500);
  }
}

/**
 * PATCH /api/member/profile
 * Updates the profile for the authenticated member.
 */
export async function PATCH(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (!playaosAuth && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = updateProfileSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const data = validated.data;
    if (data.expectedProfileId !== undefined && data.expectedProfileId !== user.id)
      return apiError("Profile changed; refresh before saving", 409);
    if (data.expectedBackend !== undefined && data.expectedBackend !== resolveBackend("members"))
      return apiError("Backend changed; refresh before saving", 409);
    if (data.eventId !== undefined && resolveBackend("members") !== "playaos")
      return apiError(LEGACY_EVENT_MESSAGE, 400);
    if (resolveBackend("members") === "playaos") {
      if (
        data.transportMode === "driving" ||
        data.transportMode === "flying" ||
        data.departureTransportMode === "driving" ||
        data.departureTransportMode === "flying"
      )
        return apiError("Choose a supported transport mode", 400);
      const name: Partial<{ firstName: string; lastName: string }> =
        data.name === undefined ? {} : splitProfileName(data.name);
      const profile = {
        ...name,
        playaName: data.playaName,
        homeCity: data.homeCity,
        socialMedia: data.socialMedia,
        showSocialsInDirectory: data.showSocialsInDirectory,
        directoryNameDisplay: data.directoryNameDisplay,
        teamInterests: data.teamInterests,
        firstName: data.firstName ?? name.firstName,
        lastName: data.lastName ?? name.lastName,
        phone: data.phone,
        birthday: data.birthday,
        bio: data.bio,
        emergencyContact: data.emergencyContact,
        emergencyContactName: data.emergencyContactName,
        emergencyContactRelationship: data.emergencyContactRelationship,
        emergencyContactPhone: data.emergencyContactPhone,
        dietaryRestrictions: data.dietaryRestrictions,
        otherAllergies: data.otherAllergies,
        hasEpipen: data.hasEpipen,
        tshirtSize: data.tshirtSize,
      };
      const campYear = {
        attendanceResponse: data.attendanceResponse,
        arrivalTime: data.arrivalTime,
        departureTime: data.departureTime,
        departureTransportMode: data.departureTransportMode,
        burnerBusDepartureDate: data.burnerBusDepartureDate,
        burnerBusDepartureTime: data.burnerBusDepartureTime,
        burnerAirArrivalDate: data.burnerAirArrivalDate,
        burnerAirArrivalTime: data.burnerAirArrivalTime,
        burnerAirDepartureDate: data.burnerAirDepartureDate,
        burnerAirDepartureTime: data.burnerAirDepartureTime,
        privatePlaneArrivalDate: data.privatePlaneArrivalDate,
        privatePlaneArrivalTime: data.privatePlaneArrivalTime,
        privatePlaneDepartureDate: data.privatePlaneDepartureDate,
        privatePlaneDepartureTime: data.privatePlaneDepartureTime,

        arrivalDate: data.arrivalDate,
        departureDate: data.departureDate,
        isBuildWeek: data.isBuildWeek,
        buildArrivalDate: data.buildArrivalDate,
        isStrike: data.isStrike,
        transportMode: data.transportMode,
        burnerBusArrivalDate: data.burnerBusArrivalDate,
        burnerBusArrivalTime: data.burnerBusArrivalTime,
        containerService: data.containerService,
        containerItemCount: data.containerItemCount,
        containerShippingNotes: data.containerShippingNotes,
        wantsBikeRental: data.wantsBikeRental,
        bikeTypePreference: data.bikeTypePreference,
        cookOrCleanPreference: data.cookOrCleanPreference,
      };
      const members = (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? ""))
        .members;
      // No year, no event and no camp field: a profile-only edit, saved with no camp scope so it also
      // works in a year with several events (playa-0i3qp.11.4.19). Camp fields without a year or
      // event still go unscoped; PlayaOS answers 409 EVENT_REQUIRED in such a year.
      const hasCampFields = Object.values(campYear).some((value) => value !== undefined);
      if (data.year === undefined && data.eventId === undefined && !hasCampFields) {
        await members.patchSelfProfile(user.id, { yearsAttended: data.yearsAttended, profile }, { scope: "profile" });
        return apiSuccess({ success: true });
      }
      await members.patchSelfProfile(user.id, {
        year: data.year,
        ...(data.eventId === undefined ? {} : { eventId: data.eventId }),
        yearsAttended: data.yearsAttended,
        profile,
        campYear,
      });
      return apiSuccess({ success: true });
    }
    if (!supabase) return apiError("Unauthorized", 401);

    const profileData: ProfileUpdate = {};
    const campYearData: Record<string, unknown> = {};

    // Profile fields
    if (data.name !== undefined) {
      const { firstName, lastName } = splitProfileName(data.name);
      profileData.first_name = firstName;
      profileData.last_name = lastName;
    }
    if (data.firstName !== undefined) profileData.first_name = data.firstName;
    if (data.lastName !== undefined) profileData.last_name = data.lastName;
    if (data.playaName !== undefined) profileData.playa_name = data.playaName;
    if (data.homeCity !== undefined) profileData.home_city = data.homeCity;
    if (data.socialMedia !== undefined) profileData.social_media = data.socialMedia;
    if (data.showSocialsInDirectory !== undefined) profileData.show_socials_in_directory = data.showSocialsInDirectory;
    if (data.directoryNameDisplay !== undefined) profileData.directory_name_display = data.directoryNameDisplay;
    if (data.teamInterests !== undefined) profileData.team_interests = data.teamInterests;
    if (data.phone !== undefined) profileData.phone = data.phone;
    if (data.birthday !== undefined) profileData.birthday = data.birthday || null;
    if (data.bio !== undefined) profileData.bio = data.bio;
    // Emergency contact (legacy + new)
    if (data.emergencyContact !== undefined) profileData.emergency_contact = data.emergencyContact;
    if (data.emergencyContactName !== undefined) profileData.emergency_contact_name = data.emergencyContactName;
    if (data.emergencyContactRelationship !== undefined)
      profileData.emergency_contact_relationship = data.emergencyContactRelationship;
    if (data.emergencyContactPhone !== undefined) profileData.emergency_contact_phone = data.emergencyContactPhone;
    // Food & gear (profile-level)
    if (data.dietaryRestrictions !== undefined) profileData.dietary_restrictions = data.dietaryRestrictions;
    if (data.otherAllergies !== undefined) profileData.other_allergies = data.otherAllergies;
    if (data.hasEpipen !== undefined) profileData.has_epipen = data.hasEpipen;
    if (data.tshirtSize !== undefined) profileData.tshirt_size = data.tshirtSize;
    // Camp year fields
    if (data.attendanceResponse !== undefined) campYearData.attendance_response = data.attendanceResponse;
    if (data.arrivalTime !== undefined) campYearData.arrival_time = data.arrivalTime;
    if (data.departureTime !== undefined) campYearData.departure_time = data.departureTime;
    if (data.departureTransportMode !== undefined) campYearData.departure_transport_mode = data.departureTransportMode;
    if (data.burnerBusDepartureDate !== undefined) campYearData.burner_bus_departure_date = data.burnerBusDepartureDate;
    if (data.burnerBusDepartureTime !== undefined) campYearData.burner_bus_departure_time = data.burnerBusDepartureTime;
    if (data.burnerAirArrivalDate !== undefined) campYearData.burner_air_arrival_date = data.burnerAirArrivalDate;
    if (data.burnerAirArrivalTime !== undefined) campYearData.burner_air_arrival_time = data.burnerAirArrivalTime;
    if (data.burnerAirDepartureDate !== undefined) campYearData.burner_air_departure_date = data.burnerAirDepartureDate;
    if (data.burnerAirDepartureTime !== undefined) campYearData.burner_air_departure_time = data.burnerAirDepartureTime;
    if (data.privatePlaneArrivalDate !== undefined)
      campYearData.private_plane_arrival_date = data.privatePlaneArrivalDate;
    if (data.privatePlaneArrivalTime !== undefined)
      campYearData.private_plane_arrival_time = data.privatePlaneArrivalTime;
    if (data.privatePlaneDepartureDate !== undefined)
      campYearData.private_plane_departure_date = data.privatePlaneDepartureDate;
    if (data.privatePlaneDepartureTime !== undefined)
      campYearData.private_plane_departure_time = data.privatePlaneDepartureTime;

    if (data.arrivalDate !== undefined) campYearData.arrival_date = data.arrivalDate;
    if (data.departureDate !== undefined) campYearData.departure_date = data.departureDate;
    if (data.isBuildWeek !== undefined) campYearData.is_build_week = data.isBuildWeek;
    if (data.buildArrivalDate !== undefined) campYearData.build_arrival_date = data.buildArrivalDate;
    if (data.isStrike !== undefined) campYearData.is_strike = data.isStrike;
    if (data.transportMode !== undefined) campYearData.transport_mode = data.transportMode;
    if (data.burnerBusArrivalDate !== undefined) campYearData.burner_bus_arrival_date = data.burnerBusArrivalDate;
    if (data.burnerBusArrivalTime !== undefined) campYearData.burner_bus_arrival_time = data.burnerBusArrivalTime;
    if (data.containerService !== undefined) campYearData.container_service = data.containerService;
    if (data.containerItemCount !== undefined) campYearData.container_item_count = data.containerItemCount;
    if (data.containerShippingNotes !== undefined) campYearData.container_shipping_notes = data.containerShippingNotes;
    if (data.wantsBikeRental !== undefined) campYearData.wants_bike_rental = data.wantsBikeRental;
    if (data.bikeTypePreference !== undefined) campYearData.bike_type_preference = data.bikeTypePreference;
    if (data.cookOrCleanPreference !== undefined) campYearData.cook_or_clean_preference = data.cookOrCleanPreference;

    if (Object.keys(profileData).length) {
      const { error: updateError } = await supabase.from("profiles").update(profileData).eq("id", user.id);
      if (updateError) return apiError(updateError.message, 500);
    }

    if (data.yearsAttended !== undefined) {
      const { data: existing, error: historyError } = await supabase
        .from("member_camp_years")
        .select("year, attendance_response")
        .eq("user_id", user.id)
        .lte("year", new Date().getUTCFullYear());
      if (historyError) return apiError(historyError.message, 500);
      const selected = new Set(data.yearsAttended);
      const removed = (existing ?? []).filter((row) => !selected.has(row.year)).map((row) => row.year);
      if (removed.length) {
        const { error: removalError } = await supabase
          .from("member_camp_years")
          .update({ attendance_response: "not_attending" })
          .eq("user_id", user.id)
          .in("year", removed);
        if (removalError) return apiError(removalError.message, 500);
      }
      const unconfirmed = new Set(
        (existing ?? [])
          .filter((row) => row.attendance_response === "undecided" || row.attendance_response === null)
          .map((row) => row.year),
      );
      for (const year of data.yearsAttended) {
        // Round-tripping retained history must not confirm an undecided response.
        if (unconfirmed.has(year)) continue;
        const { error: attendanceError } = await upsertCampYear(supabase, user.id, year, {
          attendance_response: "attending",
        });
        if (attendanceError) return apiError(attendanceError.message, 500);
      }
    }

    // Match the canonical contract: explicit annual fields take precedence over history.
    if (Object.keys(campYearData).length) {
      const { error: annualError } = await upsertCampYear(
        supabase,
        user.id,
        data.year ?? new Date().getFullYear(),
        campYearData,
      );
      if (annualError) return apiError(annualError.message, 500);
    }

    return apiSuccess({ success: true });
  } catch (error) {
    logError(error, { action: "member/profile" });
    if (error instanceof ApiClientError) return apiClientErrorResponse(error);
    return apiError("Failed to update profile", 500);
  }
}
