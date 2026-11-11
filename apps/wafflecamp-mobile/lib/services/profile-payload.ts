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

/**
 * Every key of the host's `campYear` object in apps/wafflecamp/src/app/api/member/profile/route.ts,
 * the keys the host stores per camp year or event. The host sends any of them, a null clear
 * included, as a camp write, so a profile-only save must refuse them all. This is the host's full
 * list, not the part PATCH_FIELDS can build: a persisted queue entry may carry any key.
 * __tests__/lib/services/profile-scope-write.test.ts reads the host list and fails on a gap.
 */
const CAMP_YEAR_PATCH_FIELDS: ReadonlySet<string> = new Set([
  'attendanceResponse',
  'arrivalTime',
  'departureTime',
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
  'cookOrCleanPreference',
]);

/** Selectors that only the write's own year and eventId may set, never its patch. */
const SCOPE_SELECTOR_FIELDS = ['year', 'eventId'] as const;

/** True when a patch embeds a year or event selector, which would override the write's scope. */
export function hasScopeSelectors(patch: Record<string, unknown>): boolean {
  return SCOPE_SELECTOR_FIELDS.some((key) => key in patch);
}

/** True when a built PATCH carries a camp-year or event field. */
export function hasCampYearFields(patch: Record<string, unknown>): boolean {
  return Object.keys(patch).some((key) => CAMP_YEAR_PATCH_FIELDS.has(key));
}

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
