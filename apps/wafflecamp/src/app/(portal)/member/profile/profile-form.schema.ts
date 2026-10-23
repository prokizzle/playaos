import { z } from "zod";

const createOptionalDateSchema = (errorMessage = "Date must be in YYYY-MM-DD format") =>
  z
    .string()
    .optional()
    .superRefine((value, ctx) => {
      if (!value) {
        return;
      }

      const result = z.string().date().safeParse(value);
      if (!result.success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: errorMessage });
      }
    });

const optionalDateSchema = createOptionalDateSchema();

export const birthdaySchema = createOptionalDateSchema("Birthday must be a valid date (YYYY-MM-DD)");

export const profileSchema = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  phone: z.string().optional(),
  referred_by_user_id: z.string().nullable().optional(),
  emergency_contact_name: z.string().optional(),
  emergency_contact_relationship: z.string().optional(),
  emergency_contact_phone: z.string().optional(),
  birthday: birthdaySchema,
  arrival_date: optionalDateSchema,
  arrival_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  departure_date: optionalDateSchema,
  departure_time: z.enum(["morning", "afternoon", "evening", ""]).optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: optionalDateSchema,
  is_strike: z.boolean().optional(),
  transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_arrival_date: optionalDateSchema,
  burner_bus_arrival_time: z.string().optional(),
  burner_air_arrival_date: optionalDateSchema,
  burner_air_arrival_time: z.string().optional(),
  burner_air_departure_date: optionalDateSchema,
  burner_air_departure_time: z.string().optional(),
  private_plane_arrival_date: optionalDateSchema,
  private_plane_arrival_time: z.string().optional(),
  private_plane_departure_date: optionalDateSchema,
  private_plane_departure_time: z.string().optional(),
  departure_transport_mode: z
    .enum(["personal_vehicle", "rv", "burner_bus", "burner_air", "private_plane", "rideshare", "other", "unsure"])
    .optional(),
  burner_bus_departure_date: optionalDateSchema,
  burner_bus_departure_time: z.string().optional(),
  container_service: z.string().optional(),
  container_item_count: z.number().default(0),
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
});

export type ProfileFormData = z.infer<typeof profileSchema>;

export const validateProfileFormData = (data: unknown) => {
  return profileSchema.safeParse(data);
};

export const validateBirthday = (value: unknown) => {
  return birthdaySchema.safeParse(value);
};
