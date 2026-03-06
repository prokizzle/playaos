import Link from "next/link";
import { notFound } from "next/navigation";

import { formatDistanceToNow } from "date-fns";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ArrowLeft, Mail, Phone, User, UserCheck } from "lucide-react";

import { InterviewInstructionsPanel } from "@/components/admin/interview-instructions-panel";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";

import { getAdminUsers } from "../actions";
import { getApplicationActivity, sendApplicationMessage } from "../message-actions";
import { ActivityFeedWrapper } from "./activity-feed-wrapper";
import { ApplicationActions } from "./application-actions";
import { MessageComposer } from "./message-composer";

const statusColors: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800",
  invite_sent: "bg-blue-100 text-blue-800",
  interview_scheduled: "bg-purple-100 text-purple-800",
  interviewed: "bg-indigo-100 text-indigo-800",
  approved: "bg-green-100 text-green-800",
  waitlisted: "bg-orange-100 text-orange-800",
  rejected: "bg-red-100 text-red-800",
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

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const applicantProfile = alias(profiles, "applicant_profile");
  const referredByProfile = alias(profiles, "referred_by_profile");

  const result = await db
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
    })
    .from(applications)
    .leftJoin(applicantProfile, eq(applications.userId, applicantProfile.id))
    .leftJoin(referredByProfile, eq(applications.referredByUserId, referredByProfile.id))
    .where(eq(applications.id, id))
    .limit(1);

  const row = result[0];

  if (!row) {
    notFound();
  }

  // notFound() throws so row is defined beyond this point
  const { application, profile: profileRow, referredBy: referredByRow } = row!;
  const profile = profileRow?.id ? (profileRow as { id: string; name: string | null; email: string; phone: string | null }) : null;
  const referredBy = referredByRow?.id ? (referredByRow as { id: string; name: string | null }) : null;
  const applicationSocials = application.socials;
  const notes = (application.interviewerNotes as { interviewer: string; date: string; note: string }[]) || [];

  // Fetch activity and admin users
  const [activity, admins] = await Promise.all([getApplicationActivity(id), getAdminUsers()]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/admin/applications" className="btn btn-ghost btn-sm">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <div>
            <h1 className="font-bold text-2xl text-base-content">{profile?.name || "Unknown Applicant"}</h1>
            <p className="text-base-content/60 text-sm">
              Applied {formatDistanceToNow(new Date(application.createdAt ?? ""), { addSuffix: true })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {referredBy && <span className="badge badge-success text-sm">Referred by {referredBy.name}</span>}
          {application.burningManBefore === false && (
            <span className="badge badge-warning text-sm">Virgin Burner</span>
          )}
          <span className={`badge text-sm ${statusColors[application.status ?? "pending"]}`}>
            {(application.status ?? "pending").replace("_", " ")}
          </span>
        </div>
      </div>

      {/* Rejection reason (internal, not shown to applicant) */}
      {application.rejectionReason && (application.status === "rejected" || application.status === "waitlisted") && (
        <div className="rounded-lg border border-error/30 bg-error/5 p-4">
          <p className="mb-1 font-medium text-error text-sm">Internal Rejection Reason</p>
          <p className="whitespace-pre-wrap text-base-content text-sm">{application.rejectionReason}</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main content - 2 columns */}
        <div className="space-y-6 lg:col-span-2">
          {/* Application Answers */}
          <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
            <div className="border-base-300 border-b p-6">
              <h2 className="font-semibold text-base-content text-lg">Application Answers</h2>
            </div>
            <div className="space-y-6 p-6">
              {/* How they heard about us */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">How did you hear about us?</h3>
                <p className="whitespace-pre-wrap text-base-content">{application.howHeard || "Not provided"}</p>
              </div>

              {/* Burning Man experience */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Have you been to Burning Man before?</h3>
                <p className="text-base-content">
                  {application.burningManBefore === true
                    ? "Yes"
                    : application.burningManBefore === false
                      ? "No (First-timer)"
                      : "Not specified"}
                </p>
              </div>

              {/* Why they want to join */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Why they want to join</h3>
                <p className="whitespace-pre-wrap text-base-content">{application.whyJoin || "Not provided"}</p>
              </div>

              {/* Social Media */}
              {applicationSocials && (
                <div>
                  <h3 className="mb-2 font-medium text-base-content">Social Media</h3>
                  <p className="whitespace-pre-wrap text-base-content">{applicationSocials}</p>
                </div>
              )}

              {/* Shelter info */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Shelter</h3>
                <p className="text-base-content">
                  {shelterTypeLabels[application.shelterType ?? ""] || application.shelterType || "Not specified"}
                </p>
                {application.shelterMates && (
                  <p className="mt-1 text-base-content/60 text-sm">Shelter mates: {application.shelterMates}</p>
                )}
              </div>

              {/* Ticket status */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Ticket Status</h3>
                <p className="text-base-content">
                  {ticketStatusLabels[application.ticketStatus ?? ""] || application.ticketStatus || "Not specified"}
                </p>
              </div>

              {/* Build availability */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Build Week</h3>
                <p className="text-base-content">
                  {application.buildAvailable ? "Available to help" : "Not available"}
                </p>
                {application.buildAvailable && application.buildArrival && (
                  <p className="mt-1 text-base-content/60 text-sm">Arrival: {application.buildArrival}</p>
                )}
                {application.buildAvailable && application.buildSkills && (
                  <p className="text-base-content/60 text-sm">Skills: {application.buildSkills}</p>
                )}
              </div>

              {/* Strike availability */}
              <div>
                <h3 className="mb-2 font-medium text-base-content">Strike</h3>
                <p className="text-base-content">
                  {application.strikeAvailable ? "Available to help" : "Not available"}
                </p>
                {application.strikeAvailable && application.strikeDeparture && (
                  <p className="mt-1 text-base-content/60 text-sm">Can stay until: {application.strikeDeparture}</p>
                )}
                {application.strikeAvailable && application.strikeHelp && (
                  <p className="text-base-content/60 text-sm">Will help with: {application.strikeHelp}</p>
                )}
              </div>
            </div>
          </div>

          {/* Interviewer Notes */}
          <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
            <div className="border-base-300 border-b p-6">
              <h2 className="font-semibold text-base-content text-lg">Interviewer Notes</h2>
            </div>
            <div className="p-6">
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
          <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
            <div className="border-base-300 border-b p-6">
              <h2 className="font-semibold text-base-content text-lg">Contact Info</h2>
            </div>
            <div className="space-y-4 p-6">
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
              {referredBy && (
                <div className="flex items-center gap-3">
                  <UserCheck className="h-4 w-4 text-success" />
                  <span className="font-medium text-base-content">Referred by {referredBy.name}</span>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <ApplicationActions
            application={{
              id: application.id,
              status: application.status,
              assigned_interviewer_id: application.assignedInterviewerId ?? null,
              interview_red_flags:
                (application.interviewRedFlags as { flag: string; logged_by: string; logged_at: string }[]) || [],
            }}
            admins={admins}
          />

          {/* Message Composer */}
          <MessageComposer applicationId={id} sendMessageAction={sendApplicationMessage} />
        </div>
      </div>
    </div>
  );
}
