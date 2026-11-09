/**
 * The profile form's schema. The member's own save (`updateProfile`) parses all of it; the admin
 * full edit (`updateProfileFull`) parses only its dates (`profileDatesSchema`), so it gains the date
 * checks without the member-facing name and length rules it never had (playa-0i3qp.11.2.36). This
 * lives outside the `"use server"` actions file, which may export only async functions.
 */

import { z } from "zod";

const ARRIVAL_AFTER_DEPARTURE = "Arrival date must be on or before departure date";
const INVALID_DATE = "Use a date in YYYY-MM-DD form";

/**
 * A calendar date in canonical `YYYY-MM-DD` form, or "" for a cleared field. Non-canonical input
 * such as "2026-9-30" is refused: the date-order check below compares strings, and Postgres would
 * cast either form to the same date, so "2026-10-01" before "2026-9-30" would pass and store an
 * inverted pair.
 */
const isoDate = z.iso.date();
const formDate = z
  .string()
  .refine((value) => value === "" || isoDate.safeParse(value).success, INVALID_DATE)
  .optional();

const dateShape = {
  arrival_date: formDate,
  departure_date: formDate,
  build_arrival_date: formDate,
  burner_bus_arrival_date: formDate,
  burner_air_arrival_date: formDate,
  burner_air_departure_date: formDate,
  private_plane_arrival_date: formDate,
  private_plane_departure_date: formDate,
  burner_bus_departure_date: formDate,
};

type FormDates = { arrival_date?: string; departure_date?: string };

// Both scopes reject an inverted pair before any write, with the event writer's message (N2).
function refineDateOrder(data: FormDates, ctx: z.RefinementCtx) {
  if (data.arrival_date && data.departure_date && data.arrival_date > data.departure_date) {
    ctx.addIssue({ code: "custom", message: ARRIVAL_AFTER_DEPARTURE, path: ["arrival_date"] });
  }
}

/**
 * The form's date fields alone, for a caller that must not apply the rest of the form's rules.
 * A null date is accepted as a cleared one: the admin save never parsed its input before.
 */
export const profileDatesSchema = z
  .object(Object.fromEntries(Object.keys(dateShape).map((key) => [key, formDate.nullable()])))
  .superRefine((data, ctx) => refineDateOrder(data as FormDates, ctx));

export const profileSchema = z
  .object({
    ...dateShape,
    first_name: z.string().min(1, "First name is required"),
    last_name: z.string().min(1, "Last name is required"),
    phone: z.string().optional(),
    referred_by_user_id: z.string().nullable().optional(),
    emergency_contact_name: z.string().optional(),
    emergency_contact_relationship: z.string().optional(),
    emergency_contact_phone: z.string().optional(),
    birthday: z.string().optional(),
    arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
    departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
    is_build_week: z.boolean().optional(),
    is_strike: z.boolean().optional(),
    transport_mode: z
      .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
      .optional(),
    burner_bus_arrival_time: z.string().optional(),
    burner_air_arrival_time: z.string().optional(),
    burner_air_departure_time: z.string().optional(),
    private_plane_arrival_time: z.string().optional(),
    private_plane_departure_time: z.string().optional(),
    departure_transport_mode: z
      .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
      .optional(),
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
    playa_name: z.string().max(50, "Playa name must be 50 characters or less").optional(),
    bio: z.string().max(500, "Bio must be 500 characters or less").optional(),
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
  })
  .superRefine(refineDateOrder);

export type ProfileFormData = z.infer<typeof profileSchema>;
