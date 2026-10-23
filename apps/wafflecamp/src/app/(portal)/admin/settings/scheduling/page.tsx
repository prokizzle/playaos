import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { APP_CONFIG } from "@/config/app-config";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import {
  addOverride,
  deleteAvailability,
  deleteOverride,
  getOrCreateCalendarFeedSettings,
  regenerateCalendarFeedToken,
  updateAvailability,
  updateSchedulingType,
} from "./actions";
import { AvailabilityEditor } from "./availability-editor";
import { CalendarFeedPanel } from "./calendar-feed-panel";
import { ExternalLinkForm } from "./external-link-form";
import { GoogleConnectButton } from "./google-connect-button";
import { SchedulingTypeToggle } from "./scheduling-type-toggle";
import { UpcomingInterviews } from "./upcoming-interviews";

export const metadata: Metadata = {
  title: "Interview Scheduling | Admin Settings",
};

function buildWebcalUrl(path: string, token: string) {
  const url = new URL(path, APP_CONFIG.url);
  url.protocol = "webcal:";
  url.searchParams.set("token", token);
  return url.toString();
}

interface PageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function SchedulingSettingsPage({ searchParams }: PageProps) {
  const { success, error } = await searchParams;
  const domains = await requirePlayaosAdmin();
  const feedSettingsResult = await getOrCreateCalendarFeedSettings();
  if (!feedSettingsResult.success) throw new Error(feedSettingsResult.error);
  const feedSettings = feedSettingsResult.data;
  const data = await domains.scheduling.settings();
  const interviewer = data.interviewer
    ? {
        ...data.interviewer,
        interviewer_availability: data.availability.map((row) => ({
          id: row.id,
          day_of_week: row.dayOfWeek,
          start_time: row.startTime,
          end_time: row.endTime,
          timezone: row.timezone,
        })),
        availability_overrides: data.overrides.map((row) => ({
          id: row.id,
          override_date: row.overrideDate,
          override_type: row.overrideType,
          start_time: row.startTime,
          end_time: row.endTime,
          reason: row.reason,
        })),
      }
    : null;
  const upcomingBookings = data.bookings;
  const isGoogleConnected = data.googleConnected;
  const storedType = data.interviewer?.schedulingType;
  const schedulingType = storedType === "external" || storedType === "manual" ? storedType : "google";
  const externalUrl = data.interviewer?.externalSchedulingUrl || null;
  const hasExternalLink = !!externalUrl;

  // Determine if the user has completed their scheduling setup
  const isSetupComplete =
    schedulingType === "google"
      ? isGoogleConnected
      : schedulingType === "manual"
        ? true // Manual requires no additional setup
        : hasExternalLink;
  const yourInterviewsUrl = buildWebcalUrl(
    `/api/admin/interviews/feed/${feedSettings.interviewerId}.ics`,
    feedSettings.token,
  );
  const allInterviewsUrl = buildWebcalUrl("/api/admin/interviews/feed/all.ics", feedSettings.token);

  return (
    <div className="space-y-6">
      {success === "connected" && (
        <div role="alert" className="alert alert-success">
          <span>Google Calendar connected successfully!</span>
        </div>
      )}

      {error && (
        <div role="alert" className="alert alert-error">
          <p>
            {error === "unauthorized" && "You must be an admin to connect Google Calendar."}
            {error === "auth_failed" && "Google authentication failed. Please try again."}
            {error === "exchange_failed" && "Failed to connect Google Calendar. Please try again."}
            {error === "server_error" && "An unexpected error occurred. Please try again."}
            {error === "missing_params" && "Invalid OAuth response. Please try again."}
            {!["unauthorized", "auth_failed", "exchange_failed", "server_error", "missing_params"].includes(error) &&
              `Error: ${error}`}
          </p>
        </div>
      )}

      <PageHeader
        title="Interview Scheduling"
        subtitle="Manage your availability for conducting applicant interviews."
      />

      {/* Scheduling Method Selection */}
      <section className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="mb-4 font-semibold text-base-content text-lg">Scheduling Method</h2>
        <p className="mb-6 text-base-content/70 text-sm">Choose how you want to manage your interview availability.</p>

        <SchedulingTypeToggle currentType={schedulingType} actions={{ updateSchedulingType }} />
      </section>

      {/* Upcoming Interviews */}
      <UpcomingInterviews bookings={upcomingBookings} />

      <CalendarFeedPanel
        yourInterviewsUrl={yourInterviewsUrl}
        allInterviewsUrl={allInterviewsUrl}
        actions={{ regenerateCalendarFeedToken }}
      />

      {/* Google Calendar Section */}
      {schedulingType === "google" && (
        <>
          <section className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="mb-4 font-semibold text-base-content text-lg">Google Calendar</h2>
              <p className="mb-4 text-base-content/70 text-sm">
                Connect your Google Calendar to automatically sync your availability and create interview events.
              </p>

              <GoogleConnectButton isConnected={isGoogleConnected} />

              {isGoogleConnected && (
                <p className="mt-2 text-sm text-success">
                  Calendar connected. Your availability will sync with your Google Calendar.
                </p>
              )}
            </div>
          </section>

          {/* Availability Editor - only show when Google Calendar is connected */}
          {isGoogleConnected && interviewer && (
            <section className="card bg-base-100 shadow">
              <div className="card-body">
                <h2 className="mb-4 font-semibold text-base-content text-lg">Weekly Availability</h2>
                <p className="mb-6 text-base-content/70 text-sm">
                  Set your recurring weekly schedule for interviews. Times outside these windows will not be available
                  for booking.
                </p>

                <AvailabilityEditor
                  interviewerId={interviewer.id}
                  initialPatterns={interviewer.interviewer_availability || []}
                  initialOverrides={interviewer.availability_overrides || []}
                  actions={{ updateAvailability, deleteAvailability, addOverride, deleteOverride }}
                />
              </div>
            </section>
          )}

          {!isGoogleConnected && (
            <div className="card border border-warning/30 bg-warning/10">
              <div className="card-body">
                <h3 className="mb-2 font-semibold text-warning">Connect Your Calendar</h3>
                <p className="text-base-content/70 text-sm">
                  To start conducting interviews with Google Calendar, you need to connect your account. This allows us
                  to check your availability and create interview events automatically.
                </p>
              </div>
            </div>
          )}
        </>
      )}

      {/* External Scheduling Link Section */}
      {schedulingType === "external" && (
        <section className="rounded-lg border border-base-300 bg-base-100 p-6">
          <h2 className="mb-4 font-semibold text-base-content text-lg">Scheduling Link</h2>
          <p className="mb-4 text-base-content/70 text-sm">
            Use your own scheduling tool like Calendly, Cal.com, or any other booking service.
          </p>

          <ExternalLinkForm initialUrl={externalUrl} isActive={hasExternalLink} actions={{ updateSchedulingType }} />

          {hasExternalLink && (
            <div className="mt-4 rounded-lg border border-success/30 bg-success/10 p-4">
              <p className="text-sm text-success">
                Your scheduling link is active. Applicants will be directed to your booking page.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Reply to Schedule Section */}
      {schedulingType === "manual" && (
        <section className="rounded-lg border border-base-300 bg-base-100 p-6">
          <h2 className="mb-4 font-semibold text-base-content text-lg">Reply to Schedule</h2>
          <p className="text-base-content/70 text-sm">
            When you send an interview invite, applicants will be asked to reply to the email with several times
            they&apos;re available in the next few days. Their reply will be forwarded directly to your email so you can
            coordinate a time.
          </p>

          <div className="mt-4 rounded-lg border border-success/30 bg-success/10 p-4">
            <p className="text-sm text-success">
              No additional setup needed. You&apos;re all set to send interview invites.
            </p>
          </div>
        </section>
      )}

      {/* Setup Status */}
      {!isSetupComplete && schedulingType === "google" && (
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body">
            <h3 className="mb-2 font-semibold text-info">Complete Your Setup</h3>
            <p className="text-base-content/70 text-sm">Connect your Google Calendar to start conducting interviews.</p>
          </div>
        </div>
      )}
      {!isSetupComplete && schedulingType === "external" && (
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body">
            <h3 className="mb-2 font-semibold text-info">Complete Your Setup</h3>
            <p className="text-base-content/70 text-sm">Add your scheduling link to start conducting interviews.</p>
          </div>
        </div>
      )}
    </div>
  );
}
