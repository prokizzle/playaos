import { APP_CONFIG } from "@/config/app-config";

import type { ICalEventOptions } from "./ical-event";

interface BookingRow {
  id: string;
  starts_at: string;
  ends_at: string;
  candidate_name: string;
  candidate_email: string;
  candidate_timezone: string | null;
  application_id: string;
  interviewer_name?: string | null;
}

/** Convert a booking database row to an iCal event */
export function bookingToICalEvent(booking: BookingRow): ICalEventOptions {
  const applicationUrl = `${APP_CONFIG.url}/admin/applications/${booking.application_id}`;
  const description = [
    `Applicant: ${booking.candidate_name}`,
    `Email: ${booking.candidate_email}`,
    booking.candidate_timezone ? `Timezone: ${booking.candidate_timezone}` : null,
    booking.interviewer_name ? `Interviewer: ${booking.interviewer_name}` : null,
    `Application: ${applicationUrl}`,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    uid: booking.id,
    summary: `Interview: ${booking.candidate_name}`,
    description,
    startUtc: new Date(booking.starts_at),
    endUtc: new Date(booking.ends_at),
  };
}
