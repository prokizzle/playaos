/**
 * Summer camp arrival and departure tracking helpers.
 */

import { requires } from "../index";

// =============================================================================
// ARRIVAL & DEPARTURE TRACKING
// =============================================================================

export interface AttendeeArrivalDeparture {
  user_id: string;
  arrival_date: string;
  arrival_time: string | null; // HH:MM format
  departure_date: string;
  departure_time: string | null;
  needs_ride_from_airport: boolean;
  needs_ride_to_airport: boolean;
  flight_info: string | null;
}

/**
 * Assert arrival/departure dates are within event dates
 */
export function assertArrivalDepartureWithinEvent(
  arrival: string,
  departure: string,
  eventStart: string,
  eventEnd: string,
): void {
  const arrivalDate = new Date(arrival);
  const departureDate = new Date(departure);
  const start = new Date(eventStart);
  const end = new Date(eventEnd);

  // Allow arrival 1 day before event start (early arrival)
  const earlyArrival = new Date(start);
  earlyArrival.setDate(earlyArrival.getDate() - 1);

  // Allow departure 1 day after event end (late departure)
  const lateDeparture = new Date(end);
  lateDeparture.setDate(lateDeparture.getDate() + 1);

  requires(arrivalDate >= earlyArrival, "Arrival date is too early (max 1 day before event)");
  requires(departureDate <= lateDeparture, "Departure date is too late (max 1 day after event)");
  requires(arrivalDate <= departureDate, "Arrival must be before or on departure date");
}

/**
 * Assert valid time format (HH:MM)
 */
export function assertValidTimeFormat(time: string | null): void {
  if (time === null) return;
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  requires(timeRegex.test(time), `Invalid time format: ${time}. Must be HH:MM (24-hour)`);
}

/**
 * Calculate days attending for an attendee
 */
export function calculateDaysAttending(arrival: string, departure: string): number {
  const arrivalDate = new Date(arrival);
  const departureDate = new Date(departure);
  const diffTime = departureDate.getTime() - arrivalDate.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays + 1; // Include both arrival and departure days
}

/**
 * Get attendees present on a specific date
 */
export function getAttendeesOnDate(attendees: AttendeeArrivalDeparture[], date: string): AttendeeArrivalDeparture[] {
  const targetDate = new Date(date);
  return attendees.filter((a) => {
    const arrival = new Date(a.arrival_date);
    const departure = new Date(a.departure_date);
    return arrival <= targetDate && targetDate <= departure;
  });
}
