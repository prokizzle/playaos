import {
  ApiClientError,
  type MemberProfileDetails,
  type MemberSelfProfilePatch,
  type PlayaOSClient,
} from "@playaos/api-client";

import type { Profile } from "@/app/(portal)/member/profile/profile.types";
import { buildCampYearPayload, buildProfileUpdatePayload } from "@/app/(portal)/member/profile/profile-form.helpers";
import type { ProfileFormData } from "@/app/(portal)/member/profile/profile-form.schema";

import type { PlayaosBackend } from "../flag";
import {
  getReferrerLegacy,
  getSelfProfileLegacy,
  patchSelfProfileLegacy,
  searchReferrersLegacy,
  updateSelfProfileLegacy,
} from "./self-profile-legacy";

// SDK 0.56 forwards this additive server field unchanged; retain the extension until the next SDK release.
export interface MobileSelfProfilePatch extends MemberSelfProfilePatch {
  yearsAttended?: number[];
}

export interface SelfProfileOperations {
  /**
   * With `eventId`, that event's travel state (ADR-132). `year` is sent with it: the API uses the
   * event's storage year when it has one, and the given year for an unmapped, undated event.
   */
  getSelfProfileDetails(year?: number, eventId?: string): Promise<MemberProfileDetails>;
  /**
   * The profile alone, with `campYear: null` and no event resolved (`scope=profile`,
   * playa-0i3qp.11.4.19). Answers in a year with several events, where the annual read is 409.
   */
  getSelfProfileOnly(): Promise<MemberProfileDetails>;
  /** Annual target from the same backend/client as the profile operations. */
  getSelfProfileYear(): Promise<number>;
  /** `scope: "profile"` saves profile fields and `yearsAttended` only, with no camp scope. */
  patchSelfProfile(userId: string, input: MobileSelfProfilePatch, options?: { scope?: "profile" }): Promise<void>;
  getSelfProfile(userId: string, year?: number): Promise<Profile | null>;
  updateSelfProfile(userId: string, data: ProfileFormData, year: number): Promise<void>;
  searchReferrers(
    userId: string,
    query: string,
  ): Promise<Array<{ id: string; displayName: string; fullName: string | null }>>;
  getReferrer(id: string): Promise<{ id: string; displayName: string; fullName: string | null } | null>;
}

export function fromApiSelfProfile(data: MemberProfileDetails): Profile {
  const { profile, campYear } = data;
  return {
    first_name: profile.firstName ?? "",
    last_name: profile.lastName ?? "",
    phone: profile.phone,
    emergency_contact: profile.emergencyContact,
    emergency_contact_name: profile.emergencyContactName,
    emergency_contact_relationship: profile.emergencyContactRelationship,
    emergency_contact_phone: profile.emergencyContactPhone,
    birthday: profile.birthday,
    playa_name: profile.playaName,
    bio: profile.bio,
    home_city: profile.homeCity,
    other_allergies: profile.otherAllergies,
    dietary_restrictions: profile.dietaryRestrictions,
    team_interests: profile.teamInterests,
    has_epipen: profile.hasEpipen,
    tshirt_size: profile.tshirtSize,
    referred_by_user_id: profile.referredByUserId,
    social_media: profile.socialMedia,
    show_socials_in_directory: profile.showSocialsInDirectory,
    directory_name_display: profile.directoryNameDisplay ?? "name",
    id: profile.id,
    email: profile.email ?? "",
    name: profile.name,
    role: profile.role,
    status: profile.status,
    profile_photo_path: profile.profilePhotoPath,
    referral_code: profile.referralCode,
    year_joined: profile.yearJoined,
    is_747_alumni: profile.is747Alumni,
    created_at: profile.createdAt,
    invited_at: profile.invitedAt,
    admin_roles: profile.adminRoles,
    shift_capabilities: profile.shiftCapabilities,
    arrival_date: campYear?.arrivalDate ?? null,
    departure_date: campYear?.departureDate ?? null,
    build_arrival_date: campYear?.buildArrivalDate ?? null,
    burner_bus_arrival_date: campYear?.burnerBusArrivalDate ?? null,
    burner_bus_departure_date: campYear?.burnerBusDepartureDate ?? null,
    burner_air_arrival_date: campYear?.burnerAirArrivalDate ?? null,
    burner_air_departure_date: campYear?.burnerAirDepartureDate ?? null,
    private_plane_arrival_date: campYear?.privatePlaneArrivalDate ?? null,
    private_plane_departure_date: campYear?.privatePlaneDepartureDate ?? null,
    burner_bus_arrival_time: campYear?.burnerBusArrivalTime ?? null,
    burner_bus_departure_time: campYear?.burnerBusDepartureTime ?? null,
    burner_air_arrival_time: campYear?.burnerAirArrivalTime ?? null,
    burner_air_departure_time: campYear?.burnerAirDepartureTime ?? null,
    private_plane_arrival_time: campYear?.privatePlaneArrivalTime ?? null,
    private_plane_departure_time: campYear?.privatePlaneDepartureTime ?? null,
    arrival_time: campYear?.arrivalTime ?? null,
    departure_time: campYear?.departureTime ?? null,
    transport_mode: campYear?.transportMode ?? null,
    departure_transport_mode: campYear?.departureTransportMode ?? null,
    is_build_week: campYear?.isBuildWeek ?? null,
    is_strike: campYear?.isStrike ?? null,
    wants_bike_rental: campYear?.wantsBikeRental ?? null,
    attendance_response: campYear?.attendanceResponse ?? null,
    container_service: campYear?.containerService ?? null,
    container_item_count: campYear?.containerItemCount ?? null,
    container_shipping_notes: campYear?.containerShippingNotes ?? null,
    bike_type_preference: campYear?.bikeTypePreference ?? null,
    cook_or_clean_preference: campYear?.cookOrCleanPreference ?? null,
    ticket_status: campYear?.ticketStatus ?? null,
    ticket_confirmation_number: campYear?.ticketConfirmationNumber ?? null,
    ticket_notes: campYear?.ticketNotes ?? null,
    has_will_call_ticket: campYear?.hasWillCallTicket ?? null,
    years_attended: data.yearsAttended,
    is_attending_this_year: campYear?.attendanceResponse === "attending",
  };
}

export function toApiProfilePatch(data: ProfileFormData, year: number): MemberSelfProfilePatch {
  const profile = buildProfileUpdatePayload(data);
  const campYear = buildCampYearPayload(data);
  return {
    year,
    profile: {
      firstName: profile.first_name,
      lastName: profile.last_name,
      phone: profile.phone,
      emergencyContactName: profile.emergency_contact_name,
      emergencyContactRelationship: profile.emergency_contact_relationship,
      emergencyContactPhone: profile.emergency_contact_phone,
      birthday: profile.birthday,
      playaName: profile.playa_name,
      bio: profile.bio,
      homeCity: profile.home_city,
      otherAllergies: profile.other_allergies,
      dietaryRestrictions: profile.dietary_restrictions ?? [],
      teamInterests: profile.team_interests ?? [],
      hasEpipen: profile.has_epipen ?? false,
      tshirtSize: profile.tshirt_size,
      referredByUserId: profile.referred_by_user_id,
      socialMedia: data.social_media ?? null,
      showSocialsInDirectory: profile.show_socials_in_directory ?? false,
      directoryNameDisplay: data.directory_name_display ?? "name",
    },
    campYear: {
      arrivalDate: campYear.arrival_date,
      departureDate: campYear.departure_date,
      buildArrivalDate: campYear.build_arrival_date,
      burnerBusArrivalDate: campYear.burner_bus_arrival_date,
      burnerBusDepartureDate: campYear.burner_bus_departure_date,
      burnerAirArrivalDate: campYear.burner_air_arrival_date,
      burnerAirDepartureDate: campYear.burner_air_departure_date,
      privatePlaneArrivalDate: campYear.private_plane_arrival_date,
      privatePlaneDepartureDate: campYear.private_plane_departure_date,
      burnerBusArrivalTime: campYear.burner_bus_arrival_time,
      burnerBusDepartureTime: campYear.burner_bus_departure_time,
      burnerAirArrivalTime: campYear.burner_air_arrival_time,
      burnerAirDepartureTime: campYear.burner_air_departure_time,
      privatePlaneArrivalTime: campYear.private_plane_arrival_time,
      privatePlaneDepartureTime: campYear.private_plane_departure_time,
      arrivalTime: data.arrival_time || null,
      departureTime: data.departure_time || null,
      transportMode: campYear.transport_mode,
      departureTransportMode: campYear.departure_transport_mode,
      isBuildWeek: campYear.is_build_week ?? false,
      isStrike: campYear.is_strike ?? false,
      wantsBikeRental: campYear.wants_bike_rental ?? false,
      attendanceResponse: data.attendance_response,
      containerService: campYear.container_service,
      containerItemCount: campYear.container_item_count,
      containerShippingNotes: campYear.container_shipping_notes,
      bikeTypePreference: data.bike_type_preference ?? null,
      cookOrCleanPreference: data.cook_or_clean_preference ?? null,
    },
  };
}

export function buildSelfProfileOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): SelfProfileOperations {
  if (backend === "legacy")
    return {
      async getSelfProfileDetails() {
        throw new Error("Canonical profile details require the PlayaOS backend");
      },
      async getSelfProfileOnly() {
        throw new Error("Canonical profile details require the PlayaOS backend");
      },
      getSelfProfile: () => getSelfProfileLegacy(),
      getSelfProfileYear: async () => new Date().getFullYear(),
      patchSelfProfile: patchSelfProfileLegacy,
      updateSelfProfile: updateSelfProfileLegacy,
      searchReferrers: (_userId, query) => searchReferrersLegacy(query),
      getReferrer: getReferrerLegacy,
    };
  return {
    getSelfProfileDetails: (year, eventId) =>
      getClient().members.selfProfile(
        eventId !== undefined
          ? { eventId, ...(year === undefined ? {} : { year }) }
          : year === undefined
            ? undefined
            : { year },
      ),
    getSelfProfileOnly: () => getClient().members.selfProfile({ scope: "profile" }),
    async getSelfProfileYear() {
      return (await getClient().org.get()).activeCampYear;
    },
    async patchSelfProfile(_userId, input, options) {
      const members = getClient().members;
      // Unscoped saves keep their one-argument call, so callers that pass no scope send what they did before.
      await (options?.scope
        ? members.updateSelfProfile(input, { scope: options.scope })
        : members.updateSelfProfile(input));
    },
    async getSelfProfile(_userId, year) {
      const data = await getClient().members.selfProfile({ year });
      return fromApiSelfProfile(data);
    },
    async updateSelfProfile(_userId, data, year) {
      await getClient().members.updateSelfProfile(toApiProfilePatch(data, year));
    },
    async searchReferrers(_userId, query) {
      if (query.length < 2) return [];
      return (await getClient().members.referrers({ q: query })).data.map((row) => ({
        id: row.id,
        displayName: row.name ?? "Unknown",
        fullName: row.name,
      }));
    },
    async getReferrer(id) {
      try {
        const row = await getClient().members.referrer(id);
        return { id: row.id, displayName: row.name ?? "Unknown", fullName: row.name };
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }
    },
  };
}
