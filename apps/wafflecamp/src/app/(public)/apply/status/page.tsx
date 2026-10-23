import { redirect } from "next/navigation";

import { LocalTime } from "@/components/local-time";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { getProfileById } from "@/lib/queries";
import {
  APPLY_STATUS_BLOCK_NAMES,
  APPLY_STATUS_DEFAULTS,
  type ApplyStatusBlok,
  blokText,
  getApplyStatusStory,
} from "@/lib/storyblok/apply-status";
import { createClient } from "@/lib/supabase/server";

const D = APPLY_STATUS_DEFAULTS.content;

const badgeClasses: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800",
  invite_sent: "bg-blue-100 text-blue-800",
  interview_scheduled: "bg-purple-100 text-purple-800",
  interviewed: "bg-indigo-100 text-indigo-800",
  approved: "bg-green-100 text-green-800",
  rejected: "bg-gray-100 text-gray-800",
};

function formatDate(dateString: string | null): string {
  if (!dateString) return "";
  return new Date(dateString).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusField(blok: ApplyStatusBlok | null, status: string, field: string): string {
  const key = `${status}_${field}` as keyof typeof D;
  const fallback = (D[key] as string) ?? "";
  if (!blok) return fallback;
  return blokText(blok, `${status}_${field}`, fallback);
}

export default async function ApplicationStatusPage() {
  // PLAYAOS_BACKEND=playaos: the status read (application, booking, interviewer)
  // has no PlayaOS endpoint yet. The portal's /apply shows the applicant's
  // status, so link out there (ADR-103 D6).
  redirectToPlayaosPortal("/apply");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await getProfileById(supabase, user.id, "id, name, status, role");

  if (!profile) {
    redirect("/apply");
  }

  const { data: application } = await supabase
    .from("applications")
    .select("*")
    .eq("user_id", profile.id)
    .eq("year", new Date().getFullYear())
    .single();

  if (!application) {
    redirect("/apply");
  }

  // Fetch candidate timezone from booking for display
  let candidateTimezone: string | null = null;
  if (application.interview_scheduled_at) {
    const { data: booking } = await supabase
      .from("interview_bookings")
      .select("candidate_timezone")
      .eq("application_id", application.id)
      .eq("status", "confirmed")
      .maybeSingle();
    candidateTimezone = booking?.candidate_timezone ?? null;
  }

  // When invite_sent, resolve booking URL based on interviewer's scheduling type
  let bookingUrl: string | null = null;
  if (application.status === "invite_sent" && application.assigned_interviewer_id) {
    const { data: interviewer } = await supabase
      .from("interviewers")
      .select("scheduling_type, external_scheduling_url")
      .eq("id", application.assigned_interviewer_id)
      .single();

    if (interviewer?.scheduling_type === "google") {
      bookingUrl = `/book/interview?applicationId=${application.id}`;
    } else if (interviewer?.scheduling_type === "external" && interviewer.external_scheduling_url) {
      bookingUrl = interviewer.external_scheduling_url;
    }
  }

  const status = application.status ?? "pending";
  const badgeClass = badgeClasses[status] || badgeClasses.pending;

  // Fetch Storyblok content
  const story = await getApplyStatusStory("published");
  const blok = story?.content.sections?.find((s) => s.component === APPLY_STATUS_BLOCK_NAMES.content) ?? null;

  const title = statusField(blok, status, "title");
  const description = statusField(blok, status, "description");
  const badge = statusField(blok, status, "badge");

  const detailsHeading = blok ? blokText(blok, "details_heading", D.details_heading) : D.details_heading;
  const appliedLabel = blok ? blokText(blok, "applied_label", D.applied_label) : D.applied_label;
  const yearLabel = blok ? blokText(blok, "year_label", D.year_label) : D.year_label;
  const interviewLabel = blok ? blokText(blok, "interview_label", D.interview_label) : D.interview_label;
  const dashboardButton = blok ? blokText(blok, "dashboard_button", D.dashboard_button) : D.dashboard_button;
  const inviteHelp = blok ? blokText(blok, "invite_help", D.invite_help) : D.invite_help;

  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl" data-theme-preset="waffles">
      <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
        <div className="space-y-6 bg-white px-6 py-8">
          {/* Header */}
          <div className="text-center">
            <div className="mb-4 flex justify-center">
              <span className={`badge ${badgeClass}`}>{badge}</span>
            </div>
            <h1 className="font-semibold text-2xl text-base-content">{title}</h1>
            <p className="mt-2 text-base-content/60">{description}</p>
          </div>

          {/* Interview scheduled info */}
          {application.interview_scheduled_at && (
            <div className="rounded-lg border border-base-300 bg-gray-50 p-4 text-center">
              <p className="text-base-content/60 text-sm">{interviewLabel}</p>
              <p className="font-semibold text-base-content text-lg">
                <LocalTime dateString={application.interview_scheduled_at} />
              </p>
              {candidateTimezone && (
                <p className="mt-1 text-base-content/50 text-xs">
                  Candidate timezone: {candidateTimezone.replace(/_/g, " ")}
                </p>
              )}
            </div>
          )}

          {/* Application details */}
          <div className="space-y-4">
            <h3 className="font-semibold text-base-content">{detailsHeading}</h3>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-base-content/60">{appliedLabel}</dt>
                <dd className="text-base-content">
                  {application.created_at ? formatDate(application.created_at) : "N/A"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-base-content/60">{yearLabel}</dt>
                <dd className="text-base-content">{application.year}</dd>
              </div>
            </dl>
          </div>

          {/* Approved CTA */}
          {application.status === "approved" && (
            <div className="pt-4">
              <a
                href={profile.role === "admin" ? "/admin/dashboard" : "/member/dashboard"}
                className="btn w-full border-none bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {dashboardButton}
              </a>
            </div>
          )}

          {/* Invite sent: booking link or help text */}
          {application.status === "invite_sent" &&
            (bookingUrl ? (
              <div className="pt-4 text-center">
                <a href={bookingUrl} className="btn btn-primary w-full">
                  Schedule Your Interview
                </a>
              </div>
            ) : (
              <div className="pt-4 text-center text-base-content/60 text-sm">
                <p>
                  {inviteHelp.split(/(\S+@\S+\.\S+)/).map((part) =>
                    /\S+@\S+\.\S+/.test(part) ? (
                      <a key={part} href={`mailto:${part}`} className="link link-primary">
                        {part}
                      </a>
                    ) : (
                      part
                    ),
                  )}
                </p>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
