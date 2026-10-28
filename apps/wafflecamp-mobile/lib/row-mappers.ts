import { TRANSPORT_MODES } from '@/constants/transport';
import { normalizeStoragePublicUrl } from '@/lib/storage-public-url';
import type { DirectoryMember } from '@/types/directory';
import {
  type DashboardProfile,
  DEFAULT_NOTIFICATION_PREFS,
  type ImportantDate,
  type MemberProfile,
  type PaymentSummary,
  type PushNotificationPrefs,
} from '@/types/member';

const VALID_TRANSPORT_MODES = new Set(TRANSPORT_MODES.map((m) => m.value));

/**
 * Maps a raw snake_case row from `member_current_year` / `profiles` to `MemberProfile`.
 * Single source of truth for profile field mapping — update here when the view changes.
 */
export function mapMemberProfileRow(data: Record<string, unknown>): MemberProfile {
  const transportMode = data.transport_mode as string | null;
  const departureTransportMode = data.departure_transport_mode as string | null;

  return {
    id: data.id as string,
    name: data.name as string | null,
    firstName: data.first_name as string | null,
    lastName: data.last_name as string | null,
    email: data.email as string | null,
    phone: data.phone as string | null,
    bio: data.bio as string | null,
    birthday: data.birthday as string | null,
    profilePhotoUrl: normalizeStoragePublicUrl(data.profile_photo_path as string | null),
    homeCity: data.home_city as string | null,
    playaName: data.playa_name as string | null,
    role: data.role as string | null,
    status: data.status as string | null,
    directoryNameDisplay: data.directory_name_display as string | null,
    emergencyContactName: data.emergency_contact_name as string | null,
    emergencyContactPhone: data.emergency_contact_phone as string | null,
    emergencyContactRelationship: data.emergency_contact_relationship as string | null,
    yearJoined: data.year_joined as number | null,
    arrivalDate: data.arrival_date as string | null,
    departureDate: data.departure_date as string | null,
    isBuildWeek: data.is_build_week as boolean | null,
    buildArrivalDate: data.build_arrival_date as string | null,
    isStrike: data.is_strike as boolean | null,
    transportMode: VALID_TRANSPORT_MODES.has(transportMode ?? '')
      ? (transportMode ?? undefined)
      : undefined,
    departureTransportMode: VALID_TRANSPORT_MODES.has(departureTransportMode ?? '')
      ? (departureTransportMode ?? undefined)
      : undefined,
    burnerBusArrivalDate: data.burner_bus_arrival_date as string | null,
    burnerBusArrivalTime: data.burner_bus_arrival_time as string | null,
    burnerBusDepartureDate: data.burner_bus_departure_date as string | null,
    burnerBusDepartureTime: data.burner_bus_departure_time as string | null,
    burnerAirArrivalDate: data.burner_air_arrival_date as string | null,
    burnerAirArrivalTime: data.burner_air_arrival_time as string | null,
    burnerAirDepartureDate: data.burner_air_departure_date as string | null,
    burnerAirDepartureTime: data.burner_air_departure_time as string | null,
    privatePlaneArrivalDate: data.private_plane_arrival_date as string | null,
    privatePlaneArrivalTime: data.private_plane_arrival_time as string | null,
    privatePlaneDepartureDate: data.private_plane_departure_date as string | null,
    privatePlaneDepartureTime: data.private_plane_departure_time as string | null,
    containerService: data.container_service as string | null,
    containerItemCount: data.container_item_count as number | null,
    containerShippingNotes: data.container_shipping_notes as string | null,
    wantsBikeRental: data.wants_bike_rental as boolean | null,
    bikeTypePreference: data.bike_type_preference as string | null,
    dietaryRestrictions: (data.dietary_restrictions as string[] | null) ?? undefined,
    hasEpipen: data.has_epipen as boolean | null,
    tshirtSize: data.tshirt_size as string | null,
    cookOrCleanPreference: data.cook_or_clean_preference as string | null,
    ticketStatus: data.ticket_status as string | null,
    referralCode: data.referral_code as string | null,
    isAttendingThisYear: data.is_attending_this_year as boolean | null,
    attendanceResponse: (data.attendance_response as string | null | undefined) ?? null,
    selectedDuesTier: (data.selected_dues_tier as string | undefined) ?? undefined,
    pushNotificationPrefs:
      (data.push_notification_prefs as PushNotificationPrefs | null) ?? DEFAULT_NOTIFICATION_PREFS,
    emailMarketingOptIn: (data.email_marketing_opt_in as boolean | null) ?? false,
    socialMedia: (data.social_media as MemberProfile['socialMedia'] | null) ?? undefined,
    showSocialsInDirectory: data.show_socials_in_directory as boolean | null,
  } as unknown as MemberProfile;
}

/**
 * Maps a raw row from `member_current_year` to `DirectoryMember` (full detail shape).
 */
export function mapDirectoryMemberRow(data: Record<string, unknown>): DirectoryMember {
  return {
    id: data.id as string,
    name: (data.name as string | null) ?? undefined,
    playaName: (data.playa_name as string | null) ?? undefined,
    email: (data.email as string | null) ?? undefined,
    profilePhotoUrl: normalizeStoragePublicUrl(data.profile_photo_path as string | null),
    yearJoined: (data.year_joined as number | null) ?? undefined,
    isAttendingThisYear: (data.is_attending_this_year as boolean | null) ?? undefined,
    role: (data.role as string | null) ?? undefined,
    status: (data.status as string | null) ?? undefined,
    shelterName: undefined,
    homeCity: (data.home_city as string | null) ?? undefined,
    bio: (data.bio as string | null) ?? undefined,
    socialMedia: (data.social_media as DirectoryMember['socialMedia'] | null) ?? undefined,
    showSocialsInDirectory: (data.show_socials_in_directory as boolean | null) ?? undefined,
    directoryNameDisplay: (data.directory_name_display as string | null) ?? undefined,
    is747Alumni: (data.is_747_alumni as boolean | null) ?? undefined,
    arrivalDate: (data.arrival_date as string | null) ?? undefined,
    departureDate: (data.departure_date as string | null) ?? undefined,
  };
}

/**
 * Maps a raw row from `member_current_year` to the `DashboardProfile` subset.
 */
export function mapDashboardProfileRow(data: Record<string, unknown>): DashboardProfile {
  return {
    id: data.id as string,
    name: (data.name as string | null) ?? undefined,
    email: (data.email as string | null) ?? undefined,
    role: (data.role as string | null) ?? undefined,
    status: (data.status as string | null) ?? undefined,
    isAttendingThisYear: (data.is_attending_this_year as boolean | null) ?? undefined,
    profilePhotoUrl: normalizeStoragePublicUrl(data.profile_photo_path as string | null),
    playaName: (data.playa_name as string | null) ?? undefined,
    homeCity: (data.home_city as string | null) ?? undefined,
  };
}

/**
 * Maps a raw payment status row to `PaymentSummary`, or `undefined` when no row exists.
 */
export function mapPaymentRow(
  data: {
    payment_status: string | null;
    amount_owed: number | null;
    amount_paid: number | null;
  } | null,
): PaymentSummary | undefined {
  if (!data) return undefined;
  return {
    status: data.payment_status ?? undefined,
    amountOwed: data.amount_owed ?? undefined,
    amountPaid: data.amount_paid ?? undefined,
    remaining: (data.amount_owed ?? 0) - (data.amount_paid ?? 0),
  };
}

/**
 * Maps a raw `important_dates` row to `ImportantDate`.
 */
export function mapImportantDateRow(data: Record<string, unknown>): ImportantDate {
  return {
    id: data.id as string,
    title: data.title as string,
    date: data.date as string,
    description: (data.description as string | null) ?? undefined,
    category: (data.category as string | null) ?? undefined,
  };
}
