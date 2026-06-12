import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";

import type { ProfileFormData } from "./actions";
import type { Profile } from "./profile.types";

export const dietaryOptions = [
  { id: "none", label: "No dietary restrictions or allergies" },
  { id: "vegan", label: "Vegan" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "gluten_free", label: "Gluten-free" },
  { id: "dairy_free", label: "Dairy-free / Milk" },
  { id: "nut_allergy", label: "Nut allergy" },
  { id: "shellfish", label: "Shellfish allergy" },
  { id: "egg_allergy", label: "Egg allergy" },
  { id: "wheat_allergy", label: "Wheat allergy" },
];

type SocialMedia = { instagram?: string; twitter?: string; tiktok?: string; facebook?: string };

/**
 * Convert a Profile (DB row + camp year) into form-friendly default values.
 *
 * Pre:  profile is a valid Profile (ProfileRow & CampYearFields)
 * Post: result is a valid ProfileFormData with no nulls in string fields
 *       (nulls become "" for text inputs, undefined for optional enums)
 */
export function profileToFormData(profile: Profile): ProfileFormData {
  const social = profile.socialMedia as SocialMedia | null;

  return {
    first_name: profile.firstName || "",
    last_name: profile.lastName || "",
    playa_name: profile.playaName || "",
    phone: profile.phone || "",
    referred_by_user_id: profile.referredByUserId || null,
    emergency_contact_name: profile.emergencyContactName || "",
    emergency_contact_relationship: profile.emergencyContactRelationship || "",
    emergency_contact_phone: profile.emergencyContactPhone || "",
    birthday: profile.birthday || "",
    arrival_date: profile.arrival_date || "",
    arrival_time: (profile.arrival_time as "" | "morning" | "afternoon" | "evening") || "",
    departure_date: profile.departure_date || "",
    departure_time: (profile.departure_time as "" | "morning" | "afternoon" | "evening") || "",
    attendance_response: (profile.attendance_response as AttendanceResponse | null) ?? "undecided",
    is_build_week: profile.is_build_week || false,
    build_arrival_date: profile.build_arrival_date || "",
    is_strike: profile.is_strike || false,
    transport_mode: (profile.transport_mode as ProfileFormData["transport_mode"]) || undefined,
    burner_bus_arrival_date: profile.burner_bus_arrival_date || "",
    burner_bus_arrival_time: profile.burner_bus_arrival_time || "",
    departure_transport_mode:
      (profile.departure_transport_mode as ProfileFormData["departure_transport_mode"]) || undefined,
    burner_bus_departure_date: (profile.burner_bus_departure_date as string) || "",
    burner_bus_departure_time: (profile.burner_bus_departure_time as string) || "",
    container_service: (profile.container_service as string) || "",
    container_item_count: profile.container_item_count || 0,
    container_shipping_notes: profile.container_shipping_notes || "",
    dietary_restrictions: profile.dietaryRestrictions || [],
    other_allergies: profile.otherAllergies || "",
    has_epipen: profile.hasEpipen || false,
    wants_bike_rental: profile.wants_bike_rental || false,
    bike_type_preference: (profile.bike_type_preference as "ebike" | "pedal") || undefined,
    tshirt_size: profile.tshirtSize || "",
    cook_or_clean_preference: (profile.cook_or_clean_preference as "cook" | "clean" | "no_preference") || undefined,
    team_interests: profile.teamInterests || [],
    admin_title: profile.adminTitle || "",
    bio: profile.bio || "",
    home_city: profile.homeCity || "",
    social_media: {
      instagram: social?.instagram || "",
      twitter: social?.twitter || "",
      tiktok: social?.tiktok || "",
      facebook: social?.facebook || "",
    },
    show_socials_in_directory: profile.showSocialsInDirectory || false,
    directory_name_display: (profile.directoryNameDisplay || "name") as "name" | "playa_name" | "both",
  };
}

/**
 * Toggle a dietary restriction while enforcing the mutual exclusion invariant:
 * "none" and specific restrictions cannot coexist.
 *
 * Pre:  current is a list of dietary restriction IDs
 * Post: if toggled === "none" and checked, result === ["none"]
 *       if toggled !== "none" and checked, "none" is removed from result
 *       if !checked, toggled is removed from result
 */
export function toggleDietaryRestriction(current: string[], toggled: string, checked: boolean): string[] {
  if (!checked) {
    return current.filter((d) => d !== toggled);
  }
  if (toggled === "none") {
    return ["none"];
  }
  return [...current.filter((d) => d !== "none" && d !== toggled), toggled];
}
