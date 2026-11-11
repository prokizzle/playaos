/**
 * Participation date validation (playa-0i3qp.11.2.36).
 *
 * Every participation date column is a Postgres `date`. Postgres also accepts noncanonical text such
 * as `2026-9-30` or `09/30/2026`, and that text breaks any check that compares dates as strings:
 * a valid pair could be refused, and an inverted pair could pass, reach `event_participations`'
 * check constraint as a 500, or be stored inverted in `member_camp_years`, which has no constraint.
 * Garbage reached Postgres as an unmapped 500.
 *
 * `assertParticipationDates` refuses anything but a real `YYYY-MM-DD` calendar day before a
 * writer takes a lock. `writeParticipation` and its annual mirror (`writeAnnualMirror`) both call
 * it, so every annual row write is covered too.
 */

import { ValidationError } from "@playa-os/portal-infra/errors";
import { z } from "zod";

/** Every `member_camp_years` date column; `dates.test.ts` checks this list against the schema. */
export const PARTICIPATION_DATE_FIELDS = [
  "arrivalDate",
  "departureDate",
  "buildArrivalDate",
  "burnerBusArrivalDate",
  "burnerBusDepartureDate",
  "burnerAirArrivalDate",
  "burnerAirDepartureDate",
  "privatePlaneArrivalDate",
  "privatePlaneDepartureDate",
] as const;

export type ParticipationDateField = (typeof PARTICIPATION_DATE_FIELDS)[number];

export const INVALID_PARTICIPATION_DATE = "Must be a date (YYYY-MM-DD)";

/**
 * `z.iso.date()` accepts year 0000, but Postgres has no year 0 (1 BC is followed by AD 1), so
 * `0000-01-01` would reach the database as an unmapped error. Years 0001–0099 are real dates.
 */
const isoDate = z.iso.date().refine((value) => !value.startsWith("0000-"));

/**
 * Throws `ValidationError` naming each present date field that is not null and not a `YYYY-MM-DD`
 * calendar day from year 0001 on. Absent, `undefined` and `null` values pass: they write nothing
 * or clear the column.
 */
export function assertParticipationDates(values: Readonly<Record<string, unknown>>): void {
  const invalid: Partial<Record<ParticipationDateField, string>> = {};
  for (const field of PARTICIPATION_DATE_FIELDS) {
    const value = values[field];
    if (value === undefined || value === null) continue;
    if (!isoDate.safeParse(value).success) invalid[field] = INVALID_PARTICIPATION_DATE;
  }
  if (Object.keys(invalid).length > 0) {
    throw new ValidationError("Dates must be valid calendar days in YYYY-MM-DD form", invalid);
  }
}

/**
 * True when either side is missing, or arrival is on or before departure. Both sides are canonical
 * `YYYY-MM-DD` (validated by `assertParticipationDates`, or read back from a `date` column), which
 * sorts lexically in calendar order for every year, so the strings compare directly. `Date.UTC`
 * would map years 0–99 to 1900–1999.
 */
export function datesInOrder(arrival: string | null | undefined, departure: string | null | undefined): boolean {
  if (arrival == null || departure == null) return true;
  return arrival <= departure;
}
