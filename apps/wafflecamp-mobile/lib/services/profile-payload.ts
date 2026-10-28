import type { MemberProfile } from '@/types/member';

// Keep this list aligned with the member profile PATCH contract, not the read model.
const PATCH_FIELDS = [
  'firstName',
  'lastName',
  'playaName',
  'homeCity',
  'showSocialsInDirectory',
  'directoryNameDisplay',
  'phone',
  'birthday',
  'bio',
  'emergencyContactName',
  'emergencyContactRelationship',
  'emergencyContactPhone',
  'arrivalDate',
  'departureDate',
  'isBuildWeek',
  'buildArrivalDate',
  'isStrike',
  'transportMode',
  'departureTransportMode',
  'burnerBusArrivalDate',
  'burnerBusArrivalTime',
  'burnerBusDepartureDate',
  'burnerBusDepartureTime',
  'burnerAirArrivalDate',
  'burnerAirArrivalTime',
  'burnerAirDepartureDate',
  'burnerAirDepartureTime',
  'privatePlaneArrivalDate',
  'privatePlaneArrivalTime',
  'privatePlaneDepartureDate',
  'privatePlaneDepartureTime',
  'containerService',
  'containerItemCount',
  'containerShippingNotes',
  'wantsBikeRental',
  'bikeTypePreference',
  'dietaryRestrictions',
  'hasEpipen',
  'tshirtSize',
  'cookOrCleanPreference',
  'yearsAttended',
  'attendanceResponse',
] as const satisfies readonly (keyof MemberProfile)[];

/** Build a sparse PATCH: omitted values stay omitted; cleared nullable inputs become null. */
export function toProfilePatch(data: Partial<MemberProfile>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const key of PATCH_FIELDS) {
    const value = data[key];
    if (value === undefined) continue;
    // Names and directory display are non-nullable; leave invalid inputs for server validation.
    payload[key] =
      value === '' &&
      key !== 'firstName' &&
      key !== 'lastName' &&
      key !== 'directoryNameDisplay' &&
      key !== 'attendanceResponse'
        ? null
        : value;
  }
  if (data.socialMedia !== undefined) {
    payload.socialMedia =
      data.socialMedia === null
        ? null
        : {
            instagram: data.socialMedia.instagram || null,
            twitter: data.socialMedia.twitter || null,
            tiktok: data.socialMedia.tiktok || null,
            facebook: data.socialMedia.facebook || null,
          };
  }
  return payload;
}
