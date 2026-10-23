"use client";

import { CalendarPlus, Download } from "lucide-react";

import { generateGoogleCalendarUrl } from "@/lib/calendar/ical-event";

interface AddToCalendarProps {
  bookingId: string;
  candidateName: string;
  startsAt: string;
  endsAt: string;
  applicationUrl: string;
}

export function AddToCalendar({ bookingId, candidateName, startsAt, endsAt, applicationUrl }: AddToCalendarProps) {
  const googleUrl = generateGoogleCalendarUrl({
    title: `Interview: ${candidateName}`,
    startUtc: new Date(startsAt),
    endUtc: new Date(endsAt),
    description: `Applicant: ${candidateName}\nApplication: ${applicationUrl}`,
  });

  const icsUrl = `/api/admin/interviews/${bookingId}/ical`;

  return (
    <div className="mt-2 flex items-center gap-2">
      <a
        href={googleUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-ghost btn-xs text-base-content/60"
      >
        <CalendarPlus className="h-3 w-3" />
        Google Calendar
      </a>
      <a href={icsUrl} className="btn btn-ghost btn-xs text-base-content/60">
        <Download className="h-3 w-3" />
        Download .ics
      </a>
    </div>
  );
}
