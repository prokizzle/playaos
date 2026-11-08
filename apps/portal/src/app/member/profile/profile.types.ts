import type { profiles } from "@playa-os/db/schema";
import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import type { ReactFormExtendedApi } from "@tanstack/react-form";
import type { InferSelectModel } from "drizzle-orm";

import type { ProfileFormData } from "./actions";

type ProfileRow = InferSelectModel<typeof profiles>;

export interface CampYearFields {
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
  wants_bike_rental?: boolean | null;
  bike_type_preference?: string | null;
  cook_or_clean_preference?: string | null;
  years_attended?: number[] | null;
  camp_logistics_enabled?: boolean;
  event_name?: string;
}

/**
 * Profile merged with the rendered scope's participation (ADR-132): arrival_date, transport_mode, etc.
 * come from the event's participation on an event scope, or the camp year's row on the annual path.
 * The scope's year lives on the scope, not here.
 */
export type Profile = ProfileRow &
  CampYearFields & {
    is_attending_this_year: boolean;
  };

/** The form instance returned by useForm<ProfileFormData> with no validators. */
export type ProfileFormInstance = ReactFormExtendedApi<
  ProfileFormData,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any,
  // biome-ignore lint/suspicious/noExplicitAny: FormApi generic params
  any
>;
