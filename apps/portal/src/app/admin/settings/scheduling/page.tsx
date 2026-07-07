import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import {
  adminGoogleTokens,
  availabilityOverrides as availabilityOverridesTable,
  interviewBookings,
  interviewerAvailability as interviewerAvailabilityTable,
  interviewers,
  profiles,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { formatInTimeZone } from "date-fns-tz";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { Metadata } from "next";

import { FeatureFlagGate as FeatureGate } from "@/components/feature-flag-gate";

import { AvailabilityEditor } from "./availability-editor";
import { ExternalLinkForm } from "./external-link-form";
import { GoogleConnectButton } from "./google-connect-button";
import { SchedulingTypeToggle } from "./scheduling-type-toggle";

export const metadata: Metadata = {
  title: "Vibe Check Scheduling | Admin Settings",
};

interface PageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function SchedulingSettingsPage({ searchParams }: PageProps) {
  const { success, error } = await searchParams;
  const { userId, orgId, role } = await requireOrgContext();

  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  // Get interviewer record if exists
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    where: and(eq(interviewers.userId, userId), eq(interviewers.orgId, orgId)),
  });

  // All remaining queries are independent — run in parallel
  const [interviewerAvailabilities, interviewerOverrides, upcomingBookings, googleToken] = await Promise.all([
    interviewer
      ? dbAdmin.query.interviewerAvailability.findMany({
          where: and(
            eq(interviewerAvailabilityTable.interviewerId, interviewer.id),
            eq(interviewerAvailabilityTable.orgId, orgId),
          ),
          columns: { id: true, dayOfWeek: true, startTime: true, endTime: true, timezone: true },
        })
      : Promise.resolve([]),
    interviewer
      ? dbAdmin.query.availabilityOverrides.findMany({
          where: and(
            eq(availabilityOverridesTable.interviewerId, interviewer.id),
            eq(availabilityOverridesTable.orgId, orgId),
          ),
          columns: { id: true, overrideDate: true, overrideType: true, startTime: true, endTime: true, reason: true },
        })
      : Promise.resolve([]),
    dbAdmin
      .select({
        id: interviewBookings.id,
        applicationId: interviewBookings.applicationId,
        candidateName: interviewBookings.candidateName,
        startsAt: interviewBookings.startsAt,
        endsAt: interviewBookings.endsAt,
        candidateTimezone: interviewBookings.candidateTimezone,
        googleEventId: interviewBookings.googleEventId,
        interviewerName: profiles.name,
      })
      .from(interviewBookings)
      .leftJoin(interviewers, and(eq(interviewBookings.interviewerId, interviewers.id), eq(interviewers.orgId, orgId)))
      .leftJoin(profiles, and(eq(interviewers.userId, profiles.id), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(interviewBookings.orgId, orgId),
          eq(interviewBookings.status, "confirmed"),
          gt(interviewBookings.startsAt, sql`NOW()`),
        ),
      )
      .orderBy(asc(interviewBookings.startsAt))
      .limit(50),
    dbAdmin.query.adminGoogleTokens.findFirst({
      where: and(eq(adminGoogleTokens.userId, userId), eq(adminGoogleTokens.orgId, orgId)),
      columns: { userId: true },
    }),
  ]);

  const isGoogleConnected = !!googleToken;

  const schedulingType = (interviewer?.schedulingType || "google") as "google" | "external" | "manual";
  const externalUrl = interviewer?.externalSchedulingUrl || null;
  const hasExternalLink = !!externalUrl;

  // Determine if the user has completed their scheduling setup
  const isSetupComplete =
    schedulingType === "google"
      ? isGoogleConnected
      : schedulingType === "manual"
        ? true // Manual requires no additional setup
        : hasExternalLink;

  return (
    <div className="space-y-8">
      <FeatureGate flag="google_calendar_scheduling">
        {success === "connected" && (
          <div className="alert alert-success">
            <span>Google Calendar connected successfully!</span>
          </div>
        )}

        {error && (
          <div className="alert alert-error">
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
      </FeatureGate>

      <div>
        <h1 className="font-bold text-2xl text-base-content">Vibe Check Scheduling</h1>
        <p className="mt-1 text-base-content/70">Manage your availability for conducting applicant vibe checks.</p>
      </div>

      {/* Scheduling Method Selection */}
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="mb-4 font-semibold text-base-content text-lg">Scheduling Method</h2>
          <p className="mb-6 text-base-content/70 text-sm">
            Choose how you want to manage your vibe check availability.
          </p>

          <SchedulingTypeToggle currentType={schedulingType} />
        </div>
      </section>

      {/* Google Calendar Section - gated behind feature flag */}
      <FeatureGate flag="google_calendar_scheduling">
        {schedulingType === "google" && (
          <>
            <section className="card bg-base-100 shadow">
              <div className="card-body">
                <h2 className="mb-4 font-semibold text-base-content text-lg">Google Calendar</h2>
                <p className="mb-4 text-base-content/70 text-sm">
                  Connect your Google Calendar to automatically sync your availability and create vibe check events.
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
                    Set your recurring weekly schedule for vibe checks. Times outside these windows will not be
                    available for booking.
                  </p>

                  <AvailabilityEditor
                    interviewerId={interviewer.id}
                    initialPatterns={interviewerAvailabilities.map((a) => ({
                      id: a.id,
                      day_of_week: a.dayOfWeek,
                      start_time: a.startTime,
                      end_time: a.endTime,
                      timezone: a.timezone,
                    }))}
                    initialOverrides={interviewerOverrides.map((o) => ({
                      id: o.id,
                      override_date: o.overrideDate,
                      override_type: o.overrideType,
                      start_time: o.startTime,
                      end_time: o.endTime,
                      reason: o.reason,
                    }))}
                  />
                </div>
              </section>
            )}

            {!isGoogleConnected && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-6">
                <h3 className="mb-2 font-semibold text-warning">Connect Your Calendar</h3>
                <p className="text-base-content/70 text-sm">
                  To start conducting vibe checks with Google Calendar, you need to connect your account. This allows us
                  to check your availability and create vibe check events automatically.
                </p>
              </div>
            )}
          </>
        )}
      </FeatureGate>

      {/* External Scheduling Link Section */}
      {schedulingType === "external" && (
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="mb-4 font-semibold text-base-content text-lg">Scheduling Link</h2>
            <p className="mb-4 text-base-content/70 text-sm">
              Use your own scheduling tool like Calendly, Cal.com, or any other booking service.
            </p>

            <ExternalLinkForm initialUrl={externalUrl} isActive={hasExternalLink} />

            {hasExternalLink && (
              <div className="mt-4 rounded-lg border border-success/30 bg-success/10 p-4">
                <p className="text-sm text-success">
                  Your scheduling link is active. Applicants will be directed to your booking page.
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Reply to Schedule Section */}
      {schedulingType === "manual" && (
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="mb-4 font-semibold text-base-content text-lg">Reply to Schedule</h2>
            <p className="text-base-content/70 text-sm">
              When you send a vibe check invite, applicants will be asked to reply to the email with several times
              they&apos;re available in the next few days. Their reply will be forwarded directly to your email so you
              can coordinate a time.
            </p>

            <div className="mt-4 rounded-lg border border-success/30 bg-success/10 p-4">
              <p className="text-sm text-success">
                No additional setup needed. You&apos;re all set to send vibe check invites.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Setup Status — only show for non-Google types or when Google gate is enabled */}
      {!isSetupComplete && schedulingType === "google" && (
        <FeatureGate flag="google_calendar_scheduling">
          <div className="rounded-lg border border-info/30 bg-info/10 p-6">
            <h3 className="mb-2 font-semibold text-info">Complete Your Setup</h3>
            <p className="text-base-content/70 text-sm">
              Connect your Google Calendar to start conducting vibe checks.
            </p>
          </div>
        </FeatureGate>
      )}
      {!isSetupComplete && schedulingType === "external" && (
        <div className="rounded-lg border border-info/30 bg-info/10 p-6">
          <h3 className="mb-2 font-semibold text-info">Complete Your Setup</h3>
          <p className="text-base-content/70 text-sm">Add your scheduling link to start conducting vibe checks.</p>
        </div>
      )}

      {/* Upcoming Vibe Checks */}
      {upcomingBookings.length > 0 && (
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="mb-4 font-semibold text-base-content text-lg">Upcoming Vibe Checks</h2>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Interviewer</th>
                    <th>Date & Time</th>
                    <th>Duration</th>
                    <th>Status</th>
                    <th className="sr-only">Meeting</th>
                  </tr>
                </thead>
                <tbody>
                  {upcomingBookings.map((booking) => (
                    <tr key={booking.id}>
                      <td>
                        <Link
                          href={`/admin/applications/${booking.applicationId}`}
                          className="link link-primary font-medium"
                        >
                          {booking.candidateName}
                        </Link>
                      </td>
                      <td className="text-base-content/80">{booking.interviewerName ?? "—"}</td>
                      <td className="text-base-content/80">
                        {(() => {
                          try {
                            return formatInTimeZone(
                              new Date(booking.startsAt),
                              booking.candidateTimezone,
                              "EEE, MMM d 'at' h:mm a zzz",
                            );
                          } catch {
                            return new Intl.DateTimeFormat("en-US", {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone: "UTC",
                              timeZoneName: "short",
                            }).format(new Date(booking.startsAt));
                          }
                        })()}
                      </td>
                      <td className="text-base-content/60">
                        {Math.round(
                          (new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime()) / 60000,
                        )}{" "}
                        min
                      </td>
                      <td>
                        <span className="badge badge-sm badge-success">Confirmed</span>
                      </td>
                      <td>{booking.googleEventId && <span className="badge badge-sm badge-ghost">Meet</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
