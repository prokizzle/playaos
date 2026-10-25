import { PageHeader } from "@playaos/ui";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/playaos/session";
import { getCalendarStatus, listCalendars, readSchedulingSettings } from "@/lib/playaos/scheduling";
import { AvailabilityForm } from "./_components/AvailabilityForm";
import { BookingTokenForm } from "./_components/BookingTokenForm";
import { CalendarSection } from "./_components/CalendarSection";

export const dynamic = "force-dynamic";
export default async function SchedulingPage() {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) redirect("/member");
  const settings = await readSchedulingSettings(ctx).catch(() => null);
  if (!settings)
    return (
      <div>
        <PageHeader title="Scheduling" />
        <p role="alert">Scheduling is unavailable. Please reload to try again.</p>
      </div>
    );
  const status = settings.interviewer ? await getCalendarStatus(ctx).catch(() => null) : null;
  const calendars =
    status?.connected && status.provider !== "google"
      ? await listCalendars(ctx)
          .then((list) => list.calendars)
          .catch(() => null)
      : null;

  return (
    <div>
      <PageHeader title="Scheduling" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Your availability</h2>
            <p className="text-xs text-court/50">
              This editor saves weekly windows in America/Los_Angeles at whole-minute precision. Other timezones and
              nonzero seconds are read-only.
            </p>
            {settings.interviewer ? (
              <AvailabilityForm windows={settings.availability} />
            ) : (
              <p>Your interviewer setup is not configured. Contact camp leadership.</p>
            )}
          </div>
        </section>
        <section className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Generate booking link</h2>
            {settings.bookingLinks === undefined ? (
              <p role="alert">Booking link configuration is unavailable.</p>
            ) : settings.bookingLinks.length === 0 ? (
              <p>No active booking links are configured.</p>
            ) : (
              <BookingTokenForm links={settings.bookingLinks} />
            )}
          </div>
        </section>
        <section className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Google Calendar</h2>
            {!settings.interviewer ? (
              <p>Your interviewer setup is not configured. Calendar sync is unavailable.</p>
            ) : !status ? (
              <p role="alert">Calendar status is unavailable. Please reload to try again.</p>
            ) : status.provider === "google" ? (
              <CalendarSection
                connected={{ calendarId: status.calendarId ?? undefined, name: status.calendarName ?? undefined }}
                oauthConnected={status.connected}
                calendars={[]}
              />
            ) : !status.connected ? (
              <p>Google Calendar authorization is not connected. Calendar sync is not enabled.</p>
            ) : calendars === null ? (
              <p role="alert">Calendar selection is unavailable. Please reload to try again.</p>
            ) : (
              <>
                <p>Google Calendar sync is not enabled. Choose a calendar to enable sync.</p>
                <CalendarSection connected={null} oauthConnected calendars={calendars} />
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
