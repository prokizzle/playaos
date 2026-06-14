export interface MemberFullUpdatePayload {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  playaName?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  birthday?: string | null;
  dietaryRestrictions?: unknown;
  otherAllergies?: string | null;
  hasEpipen?: boolean;
  tshirtSize?: string | null;
  adminTitle?: string | null;
  bio?: string | null;
  referredByUserId?: string | null;
  socialMedia?: unknown;
  showSocialsInDirectory?: boolean;
  directoryNameDisplay?: string | null;
  teamInterests?: unknown;
  homeCity?: string | null;
  [key: string]: unknown;
}

export interface MemberFullUpdateCampYearFields {
  arrivalDate?: string | null;
  departureDate?: string | null;
  arrivalTime?: string | null;
  departureTime?: string | null;
  isBuildWeek?: boolean;
  buildArrivalDate?: string | null;
  isStrike?: boolean;
  transportMode?: string | null;
  burnerBusArrivalDate?: string | null;
  burnerBusArrivalTime?: string | null;
  burnerAirArrivalDate?: string | null;
  burnerAirArrivalTime?: string | null;
  burnerAirDepartureDate?: string | null;
  burnerAirDepartureTime?: string | null;
  privatePlaneArrivalDate?: string | null;
  privatePlaneArrivalTime?: string | null;
  privatePlaneDepartureDate?: string | null;
  privatePlaneDepartureTime?: string | null;
  containerService?: string | null;
  containerItemCount?: number;
  containerShippingNotes?: string | null;
  wantsBikeRental?: boolean;
  bikeTypePreference?: string | null;
  cookOrCleanPreference?: string | null;
}

export type UpdateFullResult =
  | { ok: true; value: { profileId: string } }
  | { ok: false; code: "not_found" | "internal"; error: string };
