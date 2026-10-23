// app/admin/scheduling/page.tsx
import { PageHeader } from "@playaos/ui";

import { getSession } from "@/lib/playaos/session";
import {
  getAvailability,
  getCalendarStatus,
  listCalendars,
} from "@/lib/playaos/scheduling";
import { AvailabilityForm } from "./_components/AvailabilityForm";
import { BookingTokenForm } from "./_components/BookingTokenForm";
import { CalendarSection } from "./_components/CalendarSection";

export const dynamic = "force-dynamic";

export default async function SchedulingPage() {
  const ctx = await getSession();
  if (!ctx) return null;
  const interviewerId = ctx.claims.profileId;

  // Fetch current availability (best-effort).
  const avail = await getAvailability(interviewerId, ctx.session.accessToken)
    .catch(() => ({ windows: [] }));

  // Calendar sync (best-effort)
  const calStatus = await getCalendarStatus(interviewerId, ctx.session.accessToken)
    .catch(() => ({ connected: false as const, provider: "" as const, calendarId: null as null, calendarName: null as null }));
  const calList = !calStatus.connected
    ? await listCalendars(interviewerId, ctx.session.accessToken)
        .then((r) => (Array.isArray(r.calendars) ? r.calendars as { id: string; summary: string }[] : []))
        .catch(() => [])
    : [];

  return (
    <div>
      <PageHeader
        title="Scheduling"
        className="mb-6"
        titleClassName="font-bold text-2xl text-court"
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Availability */}
        <div className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Your availability</h2>
            <p className="text-xs text-court/50">
              Set your weekly interview windows. Applicants book into open slots.
            </p>
            <AvailabilityForm count={avail.windows.length} />
          </div>
        </div>

        {/* Booking token generator */}
        <div className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Generate booking link</h2>
            <p className="text-xs text-court/50">
              Creates an interview booking link for an application. Paste this link into
              the invite email (or use Notify to send it automatically).
            </p>
            <BookingTokenForm />
          </div>
        </div>

        {/* Google Calendar sync */}
        <div className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Google Calendar</h2>
            <p className="text-xs text-court/50">
              Sync interview bookings to your calendar so booked slots appear automatically.
            </p>
            <CalendarSection
              connected={
                calStatus.connected
                  ? { calendarId: calStatus.calendarId ?? undefined, name: calStatus.calendarName ?? undefined }
                  : null
              }
              calendars={calList}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
