/**
 * Where each annual `member_camp_years` column lives on a canonical event (ADR-128, ADR-132).
 *
 * The participation writer and `scripts/backfill-canonical-events.ts` both read this map, so a
 * column cannot be copied by one and dropped by the other. It has no imports so the operator
 * backfill script can load it without the portal data layer.
 *
 * Keys are Drizzle property names (camelCase). `toSnakeCase` gives the SQL column name; the unit
 * test checks both against the schema and fails when a `member_camp_years` column is unclassified.
 */

/** Row identity and bookkeeping. Never copied to an event. */
export const ANNUAL_IDENTITY_FIELDS = ["id", "userId", "year", "orgId", "createdAt", "updatedAt"] as const;

/** Annual column -> `event_participations` column. */
export const ANNUAL_TO_PARTICIPATION = {
  attendanceResponse: "attendanceResponse",
  arrivalDate: "arrivalDate",
  departureDate: "departureDate",
} as const;

/** Annual column -> `camp_participation_details` column. */
export const ANNUAL_TO_CAMP_DETAILS = {
  isBuildWeek: "isBuildCrew",
  isStrike: "isStrikeCrew",
  transportMode: "transportMode",
  ticketStatus: "ticketStatus",
  ticketConfirmationNumber: "ticketConfirmationNumber",
  vehiclePassStatus: "vehiclePassStatus",
  vehiclePassConfirmation: "vehiclePassConfirmation",
  ticketNotes: "ticketNotes",
  hasWillCallTicket: "hasWillCallTicket",
  wantsBikeRental: "wantsBikeRental",
  bikeTypePreference: "bikeTypePreference",
  cookOrCleanPreference: "cookOrCleanPreference",
  arrivalTime: "arrivalTime",
  buildArrivalDate: "buildArrivalDate",
  burnerBusArrivalDate: "burnerBusArrivalDate",
  burnerBusArrivalTime: "burnerBusArrivalTime",
  burnerAirArrivalDate: "burnerAirArrivalDate",
  burnerAirArrivalTime: "burnerAirArrivalTime",
  privatePlaneArrivalDate: "privatePlaneArrivalDate",
  privatePlaneArrivalTime: "privatePlaneArrivalTime",
  departureTime: "departureTime",
  departureTransportMode: "departureTransportMode",
  burnerBusDepartureDate: "burnerBusDepartureDate",
  burnerBusDepartureTime: "burnerBusDepartureTime",
  burnerAirDepartureDate: "burnerAirDepartureDate",
  burnerAirDepartureTime: "burnerAirDepartureTime",
  privatePlaneDepartureDate: "privatePlaneDepartureDate",
  privatePlaneDepartureTime: "privatePlaneDepartureTime",
  shelterWizardDone: "shelterWizardDone",
  containerService: "containerService",
  containerItemCount: "containerItemCount",
  containerShippingNotes: "containerShippingNotes",
} as const;

export type AnnualParticipationField = keyof typeof ANNUAL_TO_PARTICIPATION;
export type AnnualCampDetailsField = keyof typeof ANNUAL_TO_CAMP_DETAILS;
export type AnnualEventField = AnnualParticipationField | AnnualCampDetailsField;

export const ANNUAL_PARTICIPATION_FIELDS = Object.keys(ANNUAL_TO_PARTICIPATION) as AnnualParticipationField[];
export const ANNUAL_CAMP_DETAILS_FIELDS = Object.keys(ANNUAL_TO_CAMP_DETAILS) as AnnualCampDetailsField[];

/** `isBuildWeek` -> `is_build_week`. Every mapped name is plain camelCase, so this is exact. */
export function toSnakeCase(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/**
 * Camp details for one raw `member_camp_years` row (snake_case keys, as SQL returns it), keyed by
 * the `camp_participation_details` SQL column. Missing values become null.
 */
export function annualRowToCampDetailsColumns(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    ANNUAL_CAMP_DETAILS_FIELDS.map((field) => [
      toSnakeCase(ANNUAL_TO_CAMP_DETAILS[field]),
      row[toSnakeCase(field)] ?? null,
    ]),
  );
}

export type BackfilledParticipationStatus = "confirmed" | "waitlisted" | "declined" | "legacy_unknown";

/** Camp-year participation status from the member's latest application decision. */
export function participationStatusFromDecision(decision: string | null | undefined): BackfilledParticipationStatus {
  if (decision === "approved") return "confirmed";
  if (decision === "waitlisted") return "waitlisted";
  if (decision === "rejected") return "declined";
  return "legacy_unknown";
}

/** Work-weekend RSVP status. Statuses the canonical table does not know become legacy_unknown. */
export function participationStatusFromRsvp(
  sourceStatus: string | null,
): "confirmed" | "pending" | "cancelled" | "legacy_unknown" {
  if (sourceStatus === "confirmed" || sourceStatus === "pending" || sourceStatus === "cancelled") return sourceStatus;
  return "legacy_unknown";
}

/**
 * How a writer that may create a participation says what it knows about the member. `waitlisted`
 * and `declined` come only from {@link createModeFromDecision}, for the importer.
 */
export type ParticipationCreateMode = "approved" | "pending" | "legacy_unknown" | "waitlisted" | "declined";

/** Status for a participation the writer creates. `approved` uses the backfill's decision rule. */
export function participationStatusForCreate(
  mode: ParticipationCreateMode,
): "confirmed" | "pending" | "legacy_unknown" | "waitlisted" | "declined" {
  if (mode === "approved") return "confirmed";
  return mode;
}

/**
 * The create mode for a member's latest application decision. It goes through
 * {@link participationStatusFromDecision}, so an imported participation gets the status the
 * backfill gives the same decision (playa-0i3qp.11.5.16).
 */
export function createModeFromDecision(decision: string | null | undefined): ParticipationCreateMode {
  const status = participationStatusFromDecision(decision);
  return status === "confirmed" ? "approved" : status;
}
