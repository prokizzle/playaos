import { redirect } from "next/navigation";

import { requireAuth } from "@playa-os/portal-infra/errors/helpers";
import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, bookingLinks, profiles } from "@/lib/drizzle/schema/schema";

const STATUS_COPY = {
  pending_title: "Application Under Review",
  pending_description:
    "Thank you for applying! Our team is reviewing your application. We typically respond within 5-7 days.",
  pending_badge: "Pending Review",
  invite_sent_title: "Interview Invitation Sent",
  invite_sent_description:
    "Great news! We'd like to get to know you better. Please check your email for an interview invitation link and schedule a time that works for you.",
  invite_sent_badge: "Action Required",
  invite_help: "Can't find the email? Check your spam folder or contact us.",
  interview_scheduled_title: "Interview Scheduled",
  interview_scheduled_description:
    "Your interview is confirmed! We look forward to meeting you. Check your email for the calendar invite with video call details.",
  interview_scheduled_badge: "Interview Scheduled",
  interview_label: "Interview scheduled for:",
  interviewed_title: "Interview Complete",
  interviewed_description:
    "Thank you for taking the time to meet with us! We're discussing your application and will reach out soon with our decision.",
  interviewed_badge: "Under Consideration",
  approved_title: "Welcome!",
  approved_description:
    "Congratulations! Your application has been approved. Check your email for next steps including payment information and camp guidelines.",
  approved_badge: "Approved",
  dashboard_button: "Go to Member Dashboard",
  rejected_title: "Application Status",
  rejected_description:
    "Thank you for your interest. Unfortunately, we're unable to offer you a spot this year. We encourage you to apply again next year.",
  rejected_badge: "Not Accepted",
  details_heading: "Application Details",
  applied_label: "Applied:",
  year_label: "Year:",
} as const;

const D = STATUS_COPY;

const badgeClasses: Record<string, string> = {
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-primary",
  interviewed: "badge-secondary",
  approved: "badge-success",
  rejected: "badge-ghost",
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

function statusField(status: string, field: string): string {
  const key = `${status}_${field}` as keyof typeof D;
  return (D[key] as string) ?? "";
}

export default async function ApplicationStatusPage({
  searchParams: _searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  let user: { id: string; email: string | null };
  try {
    user = await requireAuth();
  } catch {
    redirect("/login");
  }

  const orgId = await getDefaultOrgId();

  const profile = await db.query.profiles.findFirst({
    columns: { id: true, name: true, status: true },
    where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
  });

  if (!profile) {
    redirect("/apply");
  }

  const application = await db.query.applications.findFirst({
    where: and(
      eq(applications.userId, profile.id),
      eq(applications.year, new Date().getFullYear()),
      eq(applications.orgId, orgId),
    ),
  });

  if (!application) {
    redirect("/apply");
  }

  // Fetch interview booking link for invite_sent applicants
  const interviewBookingLink =
    application.status === "invite_sent"
      ? await db.query.bookingLinks.findFirst({
          columns: { slug: true },
          where: and(
            eq(bookingLinks.slug, "interview"),
            eq(bookingLinks.isActive, true),
            eq(bookingLinks.orgId, orgId),
          ),
        })
      : null;

  const status = application.status ?? "pending";
  const badgeClass = badgeClasses[status] || badgeClasses.pending;

  const title = statusField(status, "title");
  const description = statusField(status, "description");
  const badge = statusField(status, "badge");

  const detailsHeading = D.details_heading;
  const appliedLabel = D.applied_label;
  const yearLabel = D.year_label;
  const interviewLabel = D.interview_label;
  const dashboardButton = D.dashboard_button;
  const inviteHelp = D.invite_help;

  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl">
      <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
        <div className="space-y-6 bg-base-100 px-6 py-8">
          {/* Header */}
          <div className="text-center">
            <div className="mb-4 flex justify-center">
              <span className={`badge ${badgeClass}`}>{badge}</span>
            </div>
            <h1 className="font-semibold text-2xl text-base-content">{title}</h1>
            <p className="mt-2 text-base-content/60">{description}</p>
          </div>

          {/* Interview scheduled info */}
          {application.interviewScheduledAt && (
            <div className="rounded-lg border border-base-300 bg-base-200 p-4 text-center">
              <p className="text-base-content/60 text-sm">{interviewLabel}</p>
              <p className="font-semibold text-base-content text-lg">{formatDate(application.interviewScheduledAt)}</p>
            </div>
          )}

          {/* Application details */}
          <div className="space-y-4">
            <h3 className="font-semibold text-base-content">{detailsHeading}</h3>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-base-content/60">{appliedLabel}</dt>
                <dd className="text-base-content">
                  {application.createdAt ? formatDate(application.createdAt) : "N/A"}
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
              <Button asChild variant="primary" className="w-full">
                <a href="/member/dashboard">{dashboardButton}</a>
              </Button>
            </div>
          )}

          {/* Push Notification Opt-In */}
          <OneSignalSubscribe />

          {/* Invite sent: schedule interview CTA + help text */}
          {application.status === "invite_sent" && (
            <>
              {interviewBookingLink && (
                <div className="pt-4">
                  <Button asChild variant="primary" className="w-full">
                    <a href={`/book/${interviewBookingLink.slug}?applicationId=${application.id}`}>
                      Schedule Your Interview
                    </a>
                  </Button>
                </div>
              )}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}
