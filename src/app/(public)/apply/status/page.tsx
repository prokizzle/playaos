import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";
import { requireAuth } from "@/lib/errors/helpers";
import {
  APPLY_STATUS_BLOCK_NAMES,
  APPLY_STATUS_DEFAULTS,
  type ApplyStatusBlok,
  applyStatusBlokText as blokText,
  getApplyStatusStory,
} from "@/lib/sanity/apply";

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

export default async function ApplicationStatusPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const params = await searchParams;
  const isDraft = params.draft === "true";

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

  const status = application.status ?? "pending";
  const badgeClass = badgeClasses[status] || badgeClasses.pending;

  const story = await getApplyStatusStory(isDraft ? "draft" : "published");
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
    <div className="w-full max-w-md sm:max-w-lg md:max-w-2xl" >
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
          {application.interviewScheduledAt && (
            <div className="rounded-lg border border-base-300 bg-gray-50 p-4 text-center">
              <p className="text-base-content/60 text-sm">{interviewLabel}</p>
              <p className="font-semibold text-base-content text-lg">
                {formatDate(application.interviewScheduledAt)}
              </p>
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
              <a
                href="/member/dashboard"
                className="btn w-full border-none bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {dashboardButton}
              </a>
            </div>
          )}

          {/* Push Notification Opt-In */}
          <OneSignalSubscribe />

          {/* Invite sent help text */}
          {application.status === "invite_sent" && (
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
          )}
        </div>
      </div>
    </div>
  );
}
