import Link from "next/link";
import { notFound } from "next/navigation";

import { formatDistanceToNow } from "date-fns";
import {
  ArrowLeft,
  Calendar,
  Flame,
  Gift,
  Hammer,
  Heart,
  Home,
  Link2,
  Mail,
  Megaphone,
  Phone,
  Ticket,
  Trash2,
  User,
} from "lucide-react";

import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";
import { AddToCalendar } from "@/components/admin/add-to-calendar";
import { ApplicationSocials } from "@/components/admin/application-socials";
import { InterviewInstructionsPanel } from "@/components/admin/interview-instructions-panel";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { APP_CONFIG } from "@/config/app-config";
import { isRealIsoDate } from "@/lib/dates";
import { getPlayaos } from "@/lib/playaos";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getMemberToken } from "@/lib/playaos/token";
import { createServiceClient } from "@/lib/supabase/server";

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  getAdminUsers,
  markInterviewComplete,
  rejectApplication,
  scheduleManualInterview,
  searchApplicationReferrers,
  sendInterviewInvite,
  updateApplicationReferrer,
  waitlistApplication,
} from "../actions";
import { applicationStatusColors as statusColors } from "../application-badges";
import { getApplicationActivity, sendApplicationMessage } from "../message-actions";
import { ActivityFeedWrapper } from "./activity-feed-wrapper";
import { ApplicationActions } from "./application-actions";
import { ApplicationReferrerCard } from "./application-referrer-card";
import { MessageComposer } from "./message-composer";
import { RealtimeApplicationListener } from "./realtime-application-listener";

/** Parse the combined why_join field into its two parts (matches step5-about.tsx format). */
function parseWhyJoin(text: string | null): { whyBurningMan: string; whatYoullBring: string } {
  if (!text) return { whyBurningMan: "", whatYoullBring: "" };
  if (text.includes("**Why Burning Man:**") && text.includes("**What I'll bring:**")) {
    const parts = text.split("**What I'll bring:**");
    return {
      whyBurningMan: parts[0].replace("**Why Burning Man:**", "").trim(),
      whatYoullBring: parts[1]?.trim() || "",
    };
  }
  // Legacy single-field response
  return { whyBurningMan: text, whatYoullBring: "" };
}

function formatBirthday(birthday: string | null): string {
  if (!birthday) return "Not provided";
  if (!isRealIsoDate(birthday)) return birthday;

  const [year, month, day] = birthday.split("-").map(Number);

  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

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

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirectToPlayaosPortal(`/admin/applications/${encodeURIComponent(id)}`);
  const supabase = createServiceClient();

  // Application record read through the facade (PLA-1332). Activity, admins and
  // the latest interview booking below stay on Supabase — separate operations.
  const memberToken = await getMemberToken();
  const application = memberToken ? await getPlayaos(memberToken).applications.getById(id) : null;

  if (!application) {
    notFound();
  }

  const profile = application.profile as {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    birthday: string | null;
  } | null;
  const referredBy = application.referred_by as { id: string; name: string } | null;
  const applicationSocials = application.socials;
  const { whyBurningMan, whatYoullBring } = parseWhyJoin(application.why_join);
  const notes = (application.interviewer_notes as { interviewer: string; date: string; note: string }[]) || [];

  // Fetch activity, admin users, and latest interview booking (with interviewer profile name)
  const [activity, admins, bookingResult] = await Promise.all([
    getApplicationActivity(id),
    getAdminUsers(),
    supabase
      .from("interview_bookings")
      .select(
        "id, starts_at, ends_at, status, candidate_name, candidate_timezone, interviewer:interviewers!interviewer_id(user_id)",
      )
      .eq("application_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const booking = bookingResult.data;
  const interviewerUserId = (booking?.interviewer as { user_id: string } | null)?.user_id;
  const assignedInterviewerName =
    application.assigned_interviewer_id && admins.find((a) => a.id === application.assigned_interviewer_id)?.name;

  return (
    <div className="space-y-6">
      <RealtimeApplicationListener applicationId={id} />
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/admin/applications" className="btn btn-ghost btn-sm shrink-0">
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <div className="min-w-0 flex-1">
          <PageHeader
            title={profile?.name || "Unknown Applicant"}
            subtitle={`Applied ${formatDistanceToNow(new Date(application.created_at ?? ""), { addSuffix: true })}`}
            actions={
              <div className="flex items-center gap-2">
                {referredBy && <span className="badge badge-success text-sm">Referred by {referredBy.name}</span>}
                {application.burning_man_before === false && (
                  <span className="badge badge-warning text-sm">Virgin Burner</span>
                )}
                <span
                  className={`badge text-sm ${statusColors[(application.status ?? "pending") as keyof typeof statusColors] ?? ""}`}
                >
                  {getStatusLabel(application.status ?? "pending")}
                </span>
              </div>
            }
          />
        </div>
      </div>

      {/* Rejection reason (internal, not shown to applicant) */}
      {application.rejection_reason && (application.status === "rejected" || application.status === "waitlisted") && (
        <div className="rounded-lg border border-error/30 bg-error/5 p-4">
          <p className="mb-1 font-medium text-error text-sm">Internal Rejection Reason</p>
          <p className="whitespace-pre-wrap text-base-content text-sm">{application.rejection_reason}</p>
        </div>
      )}

      {/* Interview info */}
      {booking && booking.status !== "cancelled" && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-center gap-3">
            <Calendar className="h-5 w-5 text-primary" />
            <div>
              <p className="font-medium text-base-content">
                Interview: <LocalTime dateString={booking.starts_at} endDateString={booking.ends_at} />
              </p>
              <p className="text-base-content/60 text-sm">
                {interviewerUserId
                  ? `with ${admins.find((a) => a.id === interviewerUserId)?.name ?? "Interviewer"}`
                  : assignedInterviewerName
                    ? `with ${assignedInterviewerName}`
                    : ""}
                {booking.candidate_timezone && ` · ${booking.candidate_timezone}`}
              </p>
              <AddToCalendar
                bookingId={booking.id}
                candidateName={booking.candidate_name}
                startsAt={booking.starts_at}
                endsAt={booking.ends_at}
                applicationUrl={`${APP_CONFIG.url}/admin/applications/${id}`}
              />
            </div>
          </div>
        </div>
      )}

      {/* Scheduled via interview_scheduled_at but no booking record (manual/external) */}
      {!booking &&
        application.interview_scheduled_at &&
        ["interview_scheduled", "invite_sent"].includes(application.status ?? "") && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
            <div className="flex items-center gap-3">
              <Calendar className="h-5 w-5 text-primary" />
              <div>
                <p className="font-medium text-base-content">
                  Interview: <LocalTime dateString={application.interview_scheduled_at} />
                </p>
                {assignedInterviewerName && (
                  <p className="text-base-content/60 text-sm">with {assignedInterviewerName}</p>
                )}
              </div>
            </div>
          </div>
        )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main content - 2 columns */}
        <div className="space-y-6 lg:col-span-2">
          {/* Application Answers */}
          <div className="card bg-base-100 shadow">
            <div className="card-body border-base-300 border-b">
              <h2 className="font-semibold text-base-content text-lg">Application Answers</h2>
            </div>
            <div className="divide-y divide-base-200">
              {/* Why Burning Man */}
              <div className="card-body">
                <div className="mb-3 flex items-center gap-2 text-base-content/60">
                  <Heart className="h-4 w-4" />
                  <h3 className="font-medium text-sm uppercase tracking-wide">Why Burning Man</h3>
                </div>
                <p className="whitespace-pre-wrap text-base-content leading-relaxed">
                  {whyBurningMan || "Not provided"}
                </p>
              </div>

              {/* What they'll bring */}
              <div className="card-body">
                <div className="mb-3 flex items-center gap-2 text-base-content/60">
                  <Gift className="h-4 w-4" />
                  <h3 className="font-medium text-sm uppercase tracking-wide">What they'll bring</h3>
                </div>
                <p className="whitespace-pre-wrap text-base-content leading-relaxed">
                  {whatYoullBring || "Not provided"}
                </p>
              </div>

              {/* How heard + Burning Man experience — discovery context */}
              <div className="grid gap-px divide-base-200 bg-base-200 sm:grid-cols-2">
                <div className="bg-base-100 p-6">
                  <div className="mb-3 flex items-center gap-2 text-base-content/60">
                    <Megaphone className="h-4 w-4" />
                    <h3 className="font-medium text-sm uppercase tracking-wide">How they heard about us</h3>
                  </div>
                  <p className="whitespace-pre-wrap text-base-content">{application.how_heard || "Not provided"}</p>
                </div>
                <div className="bg-base-100 p-6">
                  <div className="mb-3 flex items-center gap-2 text-base-content/60">
                    <Flame className="h-4 w-4" />
                    <h3 className="font-medium text-sm uppercase tracking-wide">Burning Man experience</h3>
                  </div>
                  <p className="text-base-content">
                    {application.burning_man_before === true
                      ? "Yes — returning burner"
                      : application.burning_man_before === false
                        ? "No — first-timer"
                        : "Not specified"}
                  </p>
                  {application.burning_man_before === true && application.burning_man_experience && (
                    <p className="mt-1 text-base-content/60 text-sm">{application.burning_man_experience}</p>
                  )}
                </div>
              </div>

              {/* Logistics — shelter, ticket, socials in a compact grid */}
              <div className="card-body">
                <div className="mb-4 flex items-center gap-2 text-base-content/60">
                  <h3 className="font-medium text-sm uppercase tracking-wide">Logistics</h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-lg border border-base-200 bg-base-200/30 p-4">
                    <div className="mb-2 flex items-center gap-2 text-base-content/60">
                      <Home className="h-4 w-4" />
                      <span className="font-medium text-xs uppercase tracking-wide">Shelter</span>
                    </div>
                    <p className="font-medium text-base-content text-sm">
                      {shelterTypeLabels[application.shelter_type ?? ""] || application.shelter_type || "Not specified"}
                    </p>
                    {application.shelter_mates && (
                      <p className="mt-1 text-base-content/60 text-xs">with {application.shelter_mates}</p>
                    )}
                  </div>
                  <div className="rounded-lg border border-base-200 bg-base-200/30 p-4">
                    <div className="mb-2 flex items-center gap-2 text-base-content/60">
                      <Ticket className="h-4 w-4" />
                      <span className="font-medium text-xs uppercase tracking-wide">Ticket</span>
                    </div>
                    <p className="font-medium text-base-content text-sm">
                      {ticketStatusLabels[application.ticket_status ?? ""] ||
                        application.ticket_status ||
                        "Not specified"}
                    </p>
                  </div>
                  {applicationSocials && (
                    <div className="rounded-lg border border-base-200 bg-base-200/30 p-4">
                      <div className="mb-2 flex items-center gap-2 text-base-content/60">
                        <Link2 className="h-4 w-4" />
                        <span className="font-medium text-xs uppercase tracking-wide">Socials</span>
                      </div>
                      <ApplicationSocials socials={applicationSocials} />
                    </div>
                  )}
                </div>
              </div>

              {/* Build & Strike — availability side by side */}
              <div className="grid gap-px divide-base-200 bg-base-200 sm:grid-cols-2">
                <div className="bg-base-100 p-6">
                  <div className="mb-3 flex items-center gap-2 text-base-content/60">
                    <Hammer className="h-4 w-4" />
                    <h3 className="font-medium text-sm uppercase tracking-wide">Build Week</h3>
                  </div>
                  <span className={`badge badge-sm ${application.build_available ? "badge-success" : "badge-ghost"}`}>
                    {application.build_available ? "Available" : "Not available"}
                  </span>
                  {application.build_available && (
                    <div className="mt-3 space-y-1 text-sm">
                      {application.build_arrival && (
                        <p className="text-base-content/60">
                          <span className="font-medium text-base-content">Arrival:</span> {application.build_arrival}
                        </p>
                      )}
                      {application.build_skills && (
                        <p className="text-base-content/60">
                          <span className="font-medium text-base-content">Skills:</span> {application.build_skills}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div className="bg-base-100 p-6">
                  <div className="mb-3 flex items-center gap-2 text-base-content/60">
                    <Trash2 className="h-4 w-4" />
                    <h3 className="font-medium text-sm uppercase tracking-wide">Strike</h3>
                  </div>
                  <span className={`badge badge-sm ${application.strike_available ? "badge-success" : "badge-ghost"}`}>
                    {application.strike_available ? "Available" : "Not available"}
                  </span>
                  {application.strike_available && (
                    <div className="mt-3 space-y-1 text-sm">
                      {application.strike_departure && (
                        <p className="text-base-content/60">
                          <span className="font-medium text-base-content">Stay until:</span>{" "}
                          {application.strike_departure}
                        </p>
                      )}
                      {application.strike_help && (
                        <p className="text-base-content/60">
                          <span className="font-medium text-base-content">Will help with:</span>{" "}
                          {application.strike_help}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Interviewer Notes */}
          <div className="card bg-base-100 shadow">
            <div className="card-body border-base-300 border-b">
              <h2 className="font-semibold text-base-content text-lg">Interviewer Notes</h2>
            </div>
            <div className="card-body">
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
            </div>
          </div>

          {/* Activity Feed */}
          <ActivityFeedWrapper initialActivity={activity} applicationId={id} />
        </div>

        {/* Sidebar - 1 column */}
        <div className="space-y-6">
          {/* Interview Instructions Panel */}
          <InterviewInstructionsPanel />

          {/* Contact Info */}
          <div className="card bg-base-100 shadow">
            <div className="card-body border-base-300 border-b">
              <h2 className="font-semibold text-base-content text-lg">Contact Info</h2>
            </div>
            <div className="card-body space-y-4">
              <div className="flex items-center gap-3">
                <User className="h-4 w-4 text-base-content/60" />
                <span className="text-base-content">{profile?.name || "Unknown"}</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 text-base-content/60" />
                <a href={`mailto:${profile?.email}`} className="text-primary hover:underline">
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
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-base-content/60" />
                <span className="text-base-content">
                  {formatBirthday(application.birthday ?? profile?.birthday ?? null)}
                </span>
              </div>
            </div>
          </div>

          <ApplicationReferrerCard
            applicationId={id}
            applicantUserId={application.user_id}
            initialReferrer={referredBy ? { id: referredBy.id, displayName: referredBy.name || "Unknown" } : null}
            actions={{
              searchReferrers: searchApplicationReferrers,
              updateReferrer: updateApplicationReferrer,
            }}
          />

          {/* Actions */}
          <ApplicationActions
            application={{
              id: application.id,
              status: application.status,
              assigned_interviewer_id: application.assigned_interviewer_id ?? null,
              interview_red_flags:
                (application.interview_red_flags as { flag: string; logged_by: string; logged_at: string }[]) || [],
              interview_scheduled_at: application.interview_scheduled_at ?? null,
            }}
            admins={admins}
            actions={{
              sendInterviewInvite,
              approveApplication,
              rejectApplication,
              waitlistApplication,
              addInterviewNote,
              assignInterviewer,
              markInterviewComplete,
              addRedFlag,
              scheduleManualInterview,
            }}
          />

          {/* Message Composer */}
          <MessageComposer applicationId={id} sendMessageAction={sendApplicationMessage} />
        </div>
      </div>
    </div>
  );
}
