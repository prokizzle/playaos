import { z } from "zod";

/**
 * Shared profile form schema used by both the admin full-edit procedure
 * (profiles.ts → updateFull) and the member self-service procedure
 * (profiles-self.ts → updateSelf). Lives here so neither router file has to
 * import the other (PLA-916).
 */
export const profileFormDataSchema = z.object({
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  phone: z.string().optional(),
  referred_by_user_id: z.string().nullable().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_relationship: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  birthday: z.string().optional(),
  arrival_date: z.string().optional(),
  arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  departure_date: z.string().optional(),
  departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: z.string().optional(),
  is_strike: z.boolean().optional(),
  transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_arrival_date: z.string().optional(),
  burner_bus_arrival_time: z.string().optional(),
  burner_air_arrival_date: z.string().optional(),
  burner_air_arrival_time: z.string().optional(),
  burner_air_departure_date: z.string().optional(),
  burner_air_departure_time: z.string().optional(),
  private_plane_arrival_date: z.string().optional(),
  private_plane_arrival_time: z.string().optional(),
  private_plane_departure_date: z.string().optional(),
  private_plane_departure_time: z.string().optional(),
  departure_transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_departure_date: z.string().optional(),
  burner_bus_departure_time: z.string().optional(),
  container_service: z.string().optional(),
  container_item_count: z.number().optional(),
  container_shipping_notes: z.string().optional(),
  dietary_restrictions: z.array(z.string()).optional(),
  other_allergies: z.string().optional(),
  has_epipen: z.boolean().optional(),
  wants_bike_rental: z.boolean().optional(),
  bike_type_preference: z.enum(["ebike", "pedal"]).optional(),
  tshirt_size: z.string().optional(),
  cook_or_clean_preference: z.enum(["cook", "clean", "no_preference"]).optional(),
  team_interests: z.array(z.string()).optional(),
  admin_title: z.string().optional(),
  playa_name: z.string().max(50).optional(),
  bio: z.string().max(500).optional(),
  home_city: z.string().optional(),
  social_media: z
    .object({
      instagram: z.string().optional(),
      twitter: z.string().optional(),
      tiktok: z.string().optional(),
      facebook: z.string().optional(),
    })
    .optional(),
  show_socials_in_directory: z.boolean().optional(),
  directory_name_display: z.enum(["name", "playa_name", "both"]).optional(),
  attendance_response: z.enum(["attending", "not_attending", "undecided"]).optional(),
  years_attended: z.array(z.number()).optional(),
});
