import type { AttendanceResponse } from "@/lib/queries/camp-years";
import type { Json, TablesUpdate } from "@/types/database";

import type { ProfileFormData } from "./profile-form.schema";

type SocialMedia = {
  instagram?: string | null;
  twitter?: string | null;
  tiktok?: string | null;
  facebook?: string | null;
};

type TransportMode = ProfileFormData["transport_mode"];
type DbTransportMode = Exclude<NonNullable<TransportMode>, "unsure">;

export interface ProfileFormSource {
  first_name?: string | null;
  last_name?: string | null;
  playa_name?: string | null;
  phone?: string | null;
  referred_by_user_id?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_relationship?: string | null;
  emergency_contact_phone?: string | null;
  birthday?: string | null;
  arrival_date?: string | null;
  arrival_time?: string | null;
  departure_date?: string | null;
  departure_time?: string | null;
  attendance_response?: AttendanceResponse | null;
  is_build_week?: boolean | null;
  build_arrival_date?: string | null;
  is_strike?: boolean | null;
  transport_mode?: string | null;
  burner_bus_arrival_date?: string | null;
  burner_bus_arrival_time?: string | null;
  burner_air_arrival_date?: string | null;
  burner_air_arrival_time?: string | null;
  burner_air_departure_date?: string | null;
  burner_air_departure_time?: string | null;
  private_plane_arrival_date?: string | null;
  private_plane_arrival_time?: string | null;
  private_plane_departure_date?: string | null;
  private_plane_departure_time?: string | null;
  departure_transport_mode?: string | null;
  burner_bus_departure_date?: string | null;
  burner_bus_departure_time?: string | null;
  container_service?: string | null;
  container_item_count?: number | null;
  container_shipping_notes?: string | null;
  dietary_restrictions?: string[] | null;
  other_allergies?: string | null;
  has_epipen?: boolean | null;
  wants_bike_rental?: boolean | null;
  bike_type_preference?: string | null;
  tshirt_size?: string | null;
  cook_or_clean_preference?: string | null;
  team_interests?: string[] | null;
  bio?: string | null;
  home_city?: string | null;
  social_media?: unknown;
  show_socials_in_directory?: boolean | null;
  directory_name_display?: string | null;
}

const textValue = (value: string | null | undefined): string => value || "";

const optionalTransportMode = (value: string | null | undefined): TransportMode =>
  (value || undefined) as TransportMode;

const normalizeTransportMode = (value: TransportMode): DbTransportMode | null => {
  if (!value || value === "unsure") {
    return null;
  }
  return value;
};

export const buildProfileFormState = (member: ProfileFormSource): ProfileFormData => {
  const socialMedia = member.social_media as SocialMedia | null | undefined;

  return {
    first_name: textValue(member.first_name),
    last_name: textValue(member.last_name),
    playa_name: textValue(member.playa_name),
    phone: textValue(member.phone),
    referred_by_user_id: member.referred_by_user_id || null,
    emergency_contact_name: textValue(member.emergency_contact_name),
    emergency_contact_relationship: textValue(member.emergency_contact_relationship),
    emergency_contact_phone: textValue(member.emergency_contact_phone),
    birthday: textValue(member.birthday),
    arrival_date: textValue(member.arrival_date),
    arrival_time: (member.arrival_time as ProfileFormData["arrival_time"]) || "",
    departure_date: textValue(member.departure_date),
    departure_time: (member.departure_time as ProfileFormData["departure_time"]) || "",
    // Do NOT default null → "undecided"; updateProfile writes this value
    // back to member_camp_years, so a default would silently overwrite the
    // member's real state. The layout gate forces an explicit answer before
    // the profile form is reachable for attending members.
    attendance_response: member.attendance_response ?? undefined,
    is_build_week: member.is_build_week || false,
    build_arrival_date: textValue(member.build_arrival_date),
    is_strike: member.is_strike || false,
    transport_mode: optionalTransportMode(member.transport_mode),
    burner_bus_arrival_date: textValue(member.burner_bus_arrival_date),
    burner_bus_arrival_time: textValue(member.burner_bus_arrival_time),
    burner_air_arrival_date: textValue(member.burner_air_arrival_date),
    burner_air_arrival_time: textValue(member.burner_air_arrival_time),
    burner_air_departure_date: textValue(member.burner_air_departure_date),
    burner_air_departure_time: textValue(member.burner_air_departure_time),
    private_plane_arrival_date: textValue(member.private_plane_arrival_date),
    private_plane_arrival_time: textValue(member.private_plane_arrival_time),
    private_plane_departure_date: textValue(member.private_plane_departure_date),
    private_plane_departure_time: textValue(member.private_plane_departure_time),
    departure_transport_mode: optionalTransportMode(member.departure_transport_mode),
    burner_bus_departure_date: textValue(member.burner_bus_departure_date),
    burner_bus_departure_time: textValue(member.burner_bus_departure_time),
    container_service: textValue(member.container_service),
    container_item_count: member.container_item_count || 0,
    container_shipping_notes: textValue(member.container_shipping_notes),
    dietary_restrictions: member.dietary_restrictions || [],
    other_allergies: textValue(member.other_allergies),
    has_epipen: member.has_epipen || false,
    wants_bike_rental: member.wants_bike_rental || false,
    bike_type_preference: (member.bike_type_preference as ProfileFormData["bike_type_preference"]) || undefined,
    tshirt_size: textValue(member.tshirt_size),
    cook_or_clean_preference:
      (member.cook_or_clean_preference as ProfileFormData["cook_or_clean_preference"]) || undefined,
    team_interests: member.team_interests || [],
    bio: textValue(member.bio),
    home_city: textValue(member.home_city),
    social_media: {
      instagram: textValue(socialMedia?.instagram),
      twitter: textValue(socialMedia?.twitter),
      tiktok: textValue(socialMedia?.tiktok),
      facebook: textValue(socialMedia?.facebook),
    },
    show_socials_in_directory: member.show_socials_in_directory || false,
    directory_name_display: (member.directory_name_display || "name") as ProfileFormData["directory_name_display"],
  };
};

export const buildProfileUpdatePayload = (data: ProfileFormData): TablesUpdate<"profiles"> => {
  return {
    first_name: data.first_name,
    last_name: data.last_name,
    phone: data.phone || null,
    emergency_contact_name: data.emergency_contact_name || null,
    emergency_contact_relationship: data.emergency_contact_relationship || null,
    emergency_contact_phone: data.emergency_contact_phone || null,
    birthday: data.birthday || null,
    dietary_restrictions: data.dietary_restrictions || [],
    other_allergies: data.other_allergies || null,
    has_epipen: data.has_epipen || false,
    tshirt_size: data.tshirt_size || null,
    team_interests: data.team_interests || [],
    playa_name: data.playa_name || null,
    bio: data.bio || null,
    home_city: data.home_city || null,
    referred_by_user_id: data.referred_by_user_id || null,
    social_media: (data.social_media || null) as Json | null,
    show_socials_in_directory: data.show_socials_in_directory || false,
    directory_name_display: data.directory_name_display || "name",
  };
};

export const buildCampYearPayload = (data: ProfileFormData): TablesUpdate<"member_camp_years"> => {
  return {
    arrival_date: data.arrival_date || null,
    arrival_time: data.arrival_time || null,
    departure_date: data.departure_date || null,
    departure_time: data.departure_time || null,
    is_build_week: data.is_build_week || false,
    build_arrival_date: data.build_arrival_date || null,
    is_strike: data.is_strike || false,
    transport_mode: normalizeTransportMode(data.transport_mode),
    burner_bus_arrival_date: data.burner_bus_arrival_date || null,
    burner_bus_arrival_time: data.burner_bus_arrival_time || null,
    burner_air_arrival_date: data.burner_air_arrival_date || null,
    burner_air_arrival_time: data.burner_air_arrival_time || null,
    burner_air_departure_date: data.burner_air_departure_date || null,
    burner_air_departure_time: data.burner_air_departure_time || null,
    private_plane_arrival_date: data.private_plane_arrival_date || null,
    private_plane_arrival_time: data.private_plane_arrival_time || null,
    private_plane_departure_date: data.private_plane_departure_date || null,
    private_plane_departure_time: data.private_plane_departure_time || null,
    departure_transport_mode: normalizeTransportMode(data.departure_transport_mode),
    burner_bus_departure_date: data.burner_bus_departure_date || null,
    burner_bus_departure_time: data.burner_bus_departure_time || null,
    container_service: data.container_service || null,
    container_item_count: data.container_item_count || 0,
    container_shipping_notes: data.container_shipping_notes || null,
    wants_bike_rental: data.wants_bike_rental || false,
    bike_type_preference: data.bike_type_preference || null,
    cook_or_clean_preference: data.cook_or_clean_preference || null,
    attendance_response: data.attendance_response,
  };
};
