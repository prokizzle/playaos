import type { profiles } from "@playa-os/db/schema";
import type { ParticipationPatch } from "@playa-os/portal-data/participation/write";

import type { ProfileFormData } from "./actions";

/** `undefined` and `""` are a cleared field: the form clears by unsetting (bike type, transport modes). */
function textOrNull<T extends string>(value: T | "" | undefined): T | null {
  return value === undefined || value === "" ? null : value;
}

/** Transport mode `"unsure"` is stored as no answer. */
function transportOrNull<T extends string>(value: T | "unsure" | undefined): Exclude<T, "unsure"> | null {
  return value === undefined || value === "unsure" ? null : (value as Exclude<T, "unsure">);
}

/** Profile-only columns the member edits, unchanged from the pre-ADR-132 action. */
export function buildProfileUpdate(data: ProfileFormData): Partial<typeof profiles.$inferInsert> {
  return {
    firstName: data.first_name,
    lastName: data.last_name,
    phone: data.phone || null,
    emergencyContactName: data.emergency_contact_name || null,
    emergencyContactRelationship: data.emergency_contact_relationship || null,
    emergencyContactPhone: data.emergency_contact_phone || null,
    birthday: data.birthday || null,
    dietaryRestrictions: data.dietary_restrictions || [],
    otherAllergies: data.other_allergies || null,
    hasEpipen: data.has_epipen || false,
    tshirtSize: data.tshirt_size || null,
    teamInterests: data.team_interests || [],
    playaName: data.playa_name || null,
    bio: data.bio || null,
    homeCity: data.home_city || null,
    referredByUserId: data.referred_by_user_id || null,
    socialMedia: data.social_media || null,
    showSocialsInDirectory: data.show_socials_in_directory || false,
    directoryNameDisplay: data.directory_name_display || "name",
  };
}

export interface ParticipationPatchOptions {
  /** Include the camp-details keys. The event path omits them when camp logistics is off. */
  campDetails: boolean;
  /** Include attendance. Annual scopes have no per-event attendance, so they drop it. */
  attendance: boolean;
}

/**
 * The participation patch for a profile save, in annual field names.
 *
 * Every key the form owns is mapped, so clearing a field clears it: `undefined` or `""` becomes
 * `null`, and `false` / `0` are kept. Only two things leave keys out: camp details when
 * `campDetails` is off, and attendance when `attendance` is off or the form sent none (a save
 * never clears an attendance answer it did not show). Keys the form never sends (tickets,
 * vehicle pass, will-call, shelter wizard) are never in the patch, so the writer leaves them.
 */
export function buildParticipationPatch(data: ProfileFormData, options: ParticipationPatchOptions): ParticipationPatch {
  const patch: ParticipationPatch = {
    arrivalDate: textOrNull(data.arrival_date),
    departureDate: textOrNull(data.departure_date),
  };
  if (options.attendance && data.attendance_response !== undefined) {
    patch.attendanceResponse = data.attendance_response;
  }
  if (!options.campDetails) return patch;
  return {
    ...patch,
    arrivalTime: textOrNull(data.arrival_time),
    departureTime: textOrNull(data.departure_time),
    isBuildWeek: data.is_build_week ?? false,
    buildArrivalDate: textOrNull(data.build_arrival_date),
    isStrike: data.is_strike ?? false,
    transportMode: transportOrNull(data.transport_mode),
    burnerBusArrivalDate: textOrNull(data.burner_bus_arrival_date),
    burnerBusArrivalTime: textOrNull(data.burner_bus_arrival_time),
    burnerAirArrivalDate: textOrNull(data.burner_air_arrival_date),
    burnerAirArrivalTime: textOrNull(data.burner_air_arrival_time),
    burnerAirDepartureDate: textOrNull(data.burner_air_departure_date),
    burnerAirDepartureTime: textOrNull(data.burner_air_departure_time),
    privatePlaneArrivalDate: textOrNull(data.private_plane_arrival_date),
    privatePlaneArrivalTime: textOrNull(data.private_plane_arrival_time),
    privatePlaneDepartureDate: textOrNull(data.private_plane_departure_date),
    privatePlaneDepartureTime: textOrNull(data.private_plane_departure_time),
    departureTransportMode: transportOrNull(data.departure_transport_mode),
    burnerBusDepartureDate: textOrNull(data.burner_bus_departure_date),
    burnerBusDepartureTime: textOrNull(data.burner_bus_departure_time),
    containerService: textOrNull(data.container_service),
    containerItemCount: data.container_item_count ?? 0,
    containerShippingNotes: textOrNull(data.container_shipping_notes),
    wantsBikeRental: data.wants_bike_rental ?? false,
    bikeTypePreference: textOrNull(data.bike_type_preference),
    cookOrCleanPreference: textOrNull(data.cook_or_clean_preference),
  };
}

/** Travel fields admins are told about, in annual field names. */
const TRAVEL_FIELDS = [
  { key: "arrivalDate", label: "Arrival date" },
  { key: "arrivalTime", label: "Arrival time" },
  { key: "departureDate", label: "Departure date" },
  { key: "departureTime", label: "Departure time" },
  { key: "isBuildWeek", label: "Build week" },
  { key: "buildArrivalDate", label: "Build week arrival date" },
  { key: "isStrike", label: "Strike" },
  { key: "transportMode", label: "Transport mode" },
  { key: "burnerBusArrivalDate", label: "Burner Bus arrival date" },
  { key: "burnerBusArrivalTime", label: "Burner Bus arrival time" },
  { key: "burnerAirArrivalDate", label: "Burner Air arrival date" },
  { key: "burnerAirArrivalTime", label: "Burner Air arrival time" },
  { key: "burnerAirDepartureDate", label: "Burner Air departure date" },
  { key: "burnerAirDepartureTime", label: "Burner Air departure time" },
  { key: "privatePlaneArrivalDate", label: "Private Plane arrival date" },
  { key: "privatePlaneArrivalTime", label: "Private Plane arrival time" },
  { key: "privatePlaneDepartureDate", label: "Private Plane departure date" },
  { key: "privatePlaneDepartureTime", label: "Private Plane departure time" },
  { key: "departureTransportMode", label: "Departure transport mode" },
  { key: "burnerBusDepartureDate", label: "Burner Bus departure date" },
  { key: "burnerBusDepartureTime", label: "Burner Bus departure time" },
] as const satisfies readonly { key: keyof ParticipationPatch; label: string }[];

/** `false` and `""` read as unset, as the admin notification always has. */
function normalized(value: unknown): unknown {
  return value === undefined || value === false || value === "" ? null : value;
}

/**
 * Human-readable travel changes for the admin notification: only keys this save wrote, compared
 * with the values it replaced (captured under the writer's locks). A key the save left out (camp
 * details with logistics off) is never reported as cleared.
 */
export function travelChanges(
  preEdit: Record<string, unknown>,
  patch: ParticipationPatch,
  writtenKeys: readonly (keyof ParticipationPatch)[],
): string[] {
  const written = new Set<string>(writtenKeys);
  const changes: string[] = [];
  for (const { key, label } of TRAVEL_FIELDS) {
    if (!written.has(key)) continue;
    const before = normalized(preEdit[key]);
    const after = normalized(patch[key]);
    if (String(before) !== String(after)) {
      changes.push(`${label}: ${before || "not set"} → ${after || "not set"}`);
    }
  }
  return changes;
}
