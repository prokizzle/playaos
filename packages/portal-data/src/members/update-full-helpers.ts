import type { MainEventYearPatch } from "./main-event-sync";
import type { MemberFullUpdateCampYearFields } from "./update-full-types";

export function hasCampYearFieldUpdates(
  fields: MemberFullUpdateCampYearFields | undefined,
): fields is MemberFullUpdateCampYearFields {
  return fields !== undefined && Object.keys(fields).length > 0;
}

type BikeType = MainEventYearPatch["bikeTypePreference"];

function isBikeType(value: string | null | undefined): value is BikeType {
  return value === null || value === "ebike" || value === "pedal";
}

/**
 * The camp-year fields that also live on the year's main event (ADR-132). Only fields the caller
 * set are kept; a bike type the event table cannot hold is left off the event sync.
 */
export function toMainEventYearPatch(fields: MemberFullUpdateCampYearFields): MainEventYearPatch {
  const { arrivalDate, departureDate, wantsBikeRental, bikeTypePreference } = fields;
  return {
    ...(arrivalDate !== undefined && { arrivalDate }),
    ...(departureDate !== undefined && { departureDate }),
    ...(wantsBikeRental !== undefined && { wantsBikeRental }),
    ...(isBikeType(bikeTypePreference) && { bikeTypePreference }),
  };
}
