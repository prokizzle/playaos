import Link from "next/link";
import { notFound } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { applications, events, interviewBookings, interviewers, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import type { InterviewBookingStatus } from "@playa-os/portal-data/contracts/interview-booking";
import { InterviewInstructionsPanel } from "@playa-os/portal-ui/admin/interview-instructions-panel";
import { Badge, Button, Card } from "@playaos/ui-kit";
import { formatDistanceToNow } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ArrowLeft, Calendar, Mail, Phone, User, UserCheck, Video } from "lucide-react";

import { ApplicationSocials } from "@/components/admin/application-socials";
import { requireEventFeatureInScope } from "@/lib/event-features";

import { getStatusColor, getStatusLabel } from "../../members/member-status";
import { getActiveInterviewerCount, getActiveInterviewers, getAdminUsers } from "../actions";
import { getApplicationActivity, sendApplicationMessage } from "../message-actions";
import { ActivityFeedWrapper } from "./activity-feed-wrapper";
import { ApplicationActions } from "./application-actions";
import { MessageComposer } from "./message-composer";

const bookingStatusColors: Record<InterviewBookingStatus, string> = {
  confirmed: "badge-primary",
  completed: "badge-success",
  cancelled: "badge-error",
  no_show: "badge-warning",
  expired: "badge-neutral",
};

const bookingStatusLabels: Record<InterviewBookingStatus, string> = {
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No Show",
  expired: "Expired",
};

const shelterTypeLabels: Record<string, string> = {
  joining_rv: "Joining an existing RV/Trailer",
  bringing_rv: "Bringing an RV/Trailer",
  shiftpod_tent: "Shiftpod / Tent",
  car: "Car",
  truck: "Truck",
  van: "Van",
};

const ticketStatusLabels: Record<string, string> = {
  looking: "Looking for a ticket",
  have_ticket: "Has a ticket",
};

function AnswerRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 font-medium text-base-content text-sm">{label}</h3>
      {value ?? <span className="text-base-content/40">Not provided</span>}
    </div>
  );
}

function AnswerSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <h2 className="border-base-200 border-b pb-2 font-semibold text-base-content/70 text-xs uppercase tracking-wider">
        {title}
      </h2>
      {children}
    </div>
  );
}

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { orgId } = await requireOrgContext();

  const applicantProfile = alias(profiles, "applicant_profile");
  const referredByProfile = alias(profiles, "referred_by_profile");
  const interviewerProfile = alias(profiles, "interviewer_profile");

  const [result, bookingResult, activity, admins, activeInterviewerCount, activeInterviewers] = await Promise.all([
    dbAdmin
      .select({
        application: applications,
        profile: {
          id: applicantProfile.id,
          name: applicantProfile.name,
          email: applicantProfile.email,
          phone: applicantProfile.phone,
        },
        referredBy: {
          id: referredByProfile.id,
          name: referredByProfile.name,
        },
        eventStatus: events.status,
      })
      .from(applications)
      .leftJoin(events, and(eq(applications.eventId, events.id), eq(events.orgId, orgId)))
      .leftJoin(applicantProfile, eq(applications.userId, applicantProfile.id))
      .leftJoin(referredByProfile, eq(applications.referredByUserId, referredByProfile.id))
      .where(and(eq(applications.id, id), eq(applications.orgId, orgId)))
      .limit(1),

    dbAdmin
      .select({
        booking: interviewBookings,
        interviewerName: interviewerProfile.name,
      })
      .from(interviewBookings)
      .leftJoin(interviewers, eq(interviewBookings.interviewerId, interviewers.id))
      .leftJoin(interviewerProfile, eq(interviewers.userId, interviewerProfile.id))
      .where(and(eq(interviewBookings.applicationId, id), eq(interviewBookings.orgId, orgId)))
      .orderBy(desc(interviewBookings.createdAt))
      .limit(1),

    getApplicationActivity(id),
    getAdminUsers(),
    getActiveInterviewerCount(),
    getActiveInterviewers(),
  ]);

  const row = result[0];
  if (!row) notFound();
  // The guard checks the application's own event, or the org's features for an annual application.
  await requireEventFeatureInScope("ApplicationWorkflow", orgId, row.application.eventId ?? null);

  // biome-ignore lint/style/noNonNullAssertion: notFound() above guarantees row
  const { application, profile: profileRow, referredBy: referredByRow } = row!;
  const profile = profileRow?.id
    ? (profileRow as { id: string; name: string | null; email: string; phone: string | null })
    : null;
  const referredBy = referredByRow?.id ? (referredByRow as { id: string; name: string | null }) : null;
  const applicationSocials = application.socials;
  const notes = (application.interviewerNotes as { interviewer: string; date: string; note: string }[]) || [];

  // An archived event's application is read-only, as on the list page; its writes refuse with
  // EVENT_READ_ONLY (playa-0i3qp.11.2.63). An annual application has no event and stays writable.
  const readOnly = row.eventStatus === "archived";

  const booking = bookingResult[0]?.booking ?? null;
  const interviewerName = bookingResult[0]?.interviewerName ?? null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/applications">
              <ArrowLeft className="h-4 w-4" />
              Back
            </Link>
          </Button>
          <div>
            <h1 className="font-bold text-2xl text-base-content">{profile?.name || "Unknown Applicant"}</h1>
            <p className="text-base-content/60 text-sm">
              Applied {formatDistanceToNow(new Date(application.createdAt ?? ""), { addSuffix: true })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {readOnly && <Badge tone="neutral">Archived · read-only</Badge>}
          {referredBy && <span className="badge badge-success text-sm">Referred by {referredBy.name}</span>}
          {application.burningManBefore === false && <span className="badge badge-warning text-sm">Virgin Burner</span>}
          <span className={`badge text-sm ${getStatusColor(application.status ?? "pending")}`}>
            {getStatusLabel(application.status ?? "pending")}
          </span>
        </div>
      </div>

      {/* Internal rejection reason — not shown to applicant */}
      {application.rejectionReason && (application.status === "rejected" || application.status === "waitlisted") && (
        <div className="rounded-lg border border-error/30 bg-error/5 p-4">
          <p className="mb-1 font-medium text-error text-sm">Internal Rejection Reason</p>
          <p className="whitespace-pre-wrap text-base-content text-sm">{application.rejectionReason}</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main content */}
        <div className="space-y-6 lg:col-span-2">
          {/* Application Answers — grouped by wizard step */}
          <Card title="Application Answers">
            <div className="space-y-8">
              <AnswerSection title="Contact">
                <AnswerRow label="How did you hear about us?" value={application.howHeard} />
              </AnswerSection>

              <AnswerSection title="Connection">
                <AnswerRow
                  label="Have you been to Burning Man before?"
                  value={
                    application.burningManBefore === true
                      ? "Yes"
                      : application.burningManBefore === false
                        ? "No (First-timer)"
                        : "Not specified"
                  }
                />
                {referredBy && <AnswerRow label="Referred by" value={referredBy.name} />}
              </AnswerSection>

              <AnswerSection title="Logistics">
                <AnswerRow
                  label="Shelter"
                  value={
                    <div>
                      <p>
                        {shelterTypeLabels[application.shelterType ?? ""] || application.shelterType || "Not specified"}
                      </p>
                      {application.shelterMates && (
                        <p className="text-base-content/60 text-sm">Shelter mates: {application.shelterMates}</p>
                      )}
                    </div>
                  }
                />
                <AnswerRow
                  label="Ticket Status"
                  value={
                    ticketStatusLabels[application.ticketStatus ?? ""] || application.ticketStatus || "Not specified"
                  }
                />
              </AnswerSection>

              <AnswerSection title="Participation">
                <AnswerRow
                  label="Build Week"
                  value={
                    <div>
                      <p>{application.buildAvailable ? "Available to help" : "Not available"}</p>
                      {application.buildAvailable && application.buildArrival && (
                        <p className="text-base-content/60 text-sm">Arrival: {application.buildArrival}</p>
                      )}
                      {application.buildAvailable && application.buildSkills && (
                        <p className="text-base-content/60 text-sm">Skills: {application.buildSkills}</p>
                      )}
                    </div>
                  }
                />
                <AnswerRow
                  label="Strike"
                  value={
                    <div>
                      <p>{application.strikeAvailable ? "Available to help" : "Not available"}</p>
                      {application.strikeAvailable && application.strikeDeparture && (
                        <p className="text-base-content/60 text-sm">Can stay until: {application.strikeDeparture}</p>
                      )}
                      {application.strikeAvailable && application.strikeHelp && (
                        <p className="text-base-content/60 text-sm">Will help with: {application.strikeHelp}</p>
                      )}
                    </div>
                  }
                />
              </AnswerSection>

              <AnswerSection title="About You">
                <AnswerRow
                  label="Why they want to join"
                  value={application.whyJoin ? <p className="whitespace-pre-wrap">{application.whyJoin}</p> : null}
                />
                {applicationSocials && (
                  <AnswerRow label="Social Media" value={<ApplicationSocials socials={applicationSocials} />} />
                )}
              </AnswerSection>
            </div>
          </Card>

          {/* Interviewer Notes */}
          <Card title="Interviewer Notes">
            {notes.length > 0 ? (
              <div className="space-y-4">
                {notes.map((note) => (
                  <div key={`${note.interviewer}-${note.date}`} className="border-primary/30 border-l-2 pl-4">
                    <p className="whitespace-pre-wrap text-base-content">{note.note}</p>
                    <p className="mt-1 text-base-content/60 text-sm">
                      — {note.interviewer}, {formatDistanceToNow(new Date(note.date), { addSuffix: true })}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-base-content/60">No notes yet.</p>
            )}
          </Card>

          {/* Activity Feed */}
          <ActivityFeedWrapper initialActivity={activity.items} loadError={activity.loadError} applicationId={id} />
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <InterviewInstructionsPanel />

          {/* Vibe Check booking */}
          {booking ? (
            <Card title="Vibe Check">
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-base-content/60" />
                  <div>
                    <p className="font-medium text-base-content text-sm">
                      {formatInTimeZone(
                        new Date(booking.startsAt),
                        booking.candidateTimezone,
                        "EEE, MMM d, yyyy 'at' h:mm a zzz",
                      )}
                    </p>
                    <p className="text-base-content/60 text-xs">
                      {Math.round((new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime()) / 60000)}{" "}
                      min
                    </p>
                  </div>
                </div>

                {interviewerName && (
                  <div className="flex items-center gap-3">
                    <User className="h-4 w-4 shrink-0 text-base-content/60" />
                    <span className="text-base-content text-sm">{interviewerName}</span>
                  </div>
                )}

                {booking.googleEventId && (
                  <div className="flex items-center gap-3">
                    <Video className="h-4 w-4 shrink-0 text-base-content/60" />
                    <span className="text-base-content/60 text-sm">Google Meet (link sent to candidate)</span>
                  </div>
                )}

                <div className="pt-1">
                  <span
                    className={`badge badge-sm ${bookingStatusColors[booking.status as InterviewBookingStatus] ?? "badge-neutral"}`}
                  >
                    {bookingStatusLabels[booking.status as InterviewBookingStatus] ?? booking.status}
                  </span>
                </div>
              </div>
            </Card>
          ) : (
            application.status === "invite_sent" && (
              <Card title="Vibe Check">
                <p className="text-base-content/60 text-sm">Vibe check invite sent — awaiting booking.</p>
              </Card>
            )
          )}

          {/* Contact Info */}
          <Card title="Contact Info">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <User className="h-4 w-4 text-base-content/60" />
                <span className="text-base-content">{profile?.name || "Unknown"}</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 text-base-content/60" />
                <a
                  href={profile?.email ? `mailto:${profile.email}` : undefined}
                  className="text-primary hover:underline"
                >
                  {profile?.email || "No email"}
                </a>
              </div>
              {profile?.phone && (
                <div className="flex items-center gap-3">
                  <Phone className="h-4 w-4 text-base-content/60" />
                  <a href={`tel:${profile.phone}`} className="text-primary hover:underline">
                    {profile.phone}
                  </a>
                </div>
              )}
              {referredBy && (
                <div className="flex items-center gap-3">
                  <UserCheck className="h-4 w-4 text-success" />
                  <span className="font-medium text-base-content">Referred by {referredBy.name}</span>
                </div>
              )}
            </div>
          </Card>

          {/* Actions */}
          <ApplicationActions
            application={{
              id: application.id,
              status: application.status,
              event_id: application.eventId ?? null,
              assigned_interviewer_id: application.assignedInterviewerId ?? null,
              interview_red_flags:
                (application.interviewRedFlags as { flag: string; logged_by: string; logged_at: string }[]) || [],
            }}
            admins={admins}
            readOnly={readOnly}
            hasActiveInterviewers={activeInterviewerCount > 0}
            interviewers={activeInterviewers}
            existingBooking={
              bookingResult[0] && bookingResult[0].booking.status === "confirmed"
                ? {
                    startsAt: bookingResult[0].booking.startsAt,
                    interviewerName: bookingResult[0].interviewerName ?? "Unknown",
                    timezone: bookingResult[0].booking.candidateTimezone,
                  }
                : null
            }
          />

          {/* Message Composer */}
          {!readOnly && <MessageComposer applicationId={id} sendMessageAction={sendApplicationMessage} />}
        </div>
      </div>
    </div>
  );
}
