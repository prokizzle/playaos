import type { ReactNode } from "react";

import type { MemberDashboard as MemberDashboardData } from "@playaos/api-client";
import type { DashboardChecklistItem, DashboardChecklistSection } from "@playaos/ui";
import { AlertTriangle, Calendar, Check, FileText, Flame, MapPin, Pencil } from "lucide-react";

import { Card } from "./card.js";
import { DashboardChecklist } from "./dashboard-checklist.js";
import { cn } from "./lib/cn.js";

/**
 * Count templates accept {count}, pluralized reminders accept {plural},
 * and progress accepts {complete}/{total}.
 */
export interface MemberDashboardCopy {
  welcome: string;
  subtitle: string;
  shiftsTitle: string;
  shiftsAction: string;
  datesTitle: string;
  datesAction: string;
  emptyDates: string;
  meetingsTitle: string;
  meetingsAction: string;
  documentsTitle: string;
  documentsAction: string;
  profileTitle: string;
  profileAction: string;
  attendanceLabel: string;
  emptyPlayaName: string;
  emptyCity: string;
  emptyBio: string;
  emptyAttendance: string;
  camper: string;
  upcomingCount: string;
  mandatoryMeetings: string;
  rsvpAction: string;
  rsvpLabel: string;
  requiredMeeting: string;
  rsvped: string;
  loading: string;
  unavailable: string;
  pendingDocuments: string;
  suggestionsTitle: string;
  gettingStartedTitle: string;
  readinessTitle: string;
  completeCount: string;
}
export interface MemberDashboardView
  extends Pick<
    MemberDashboardData,
    "yearsAttended" | "upcomingShiftCount" | "importantDates" | "pendingDocuments" | "upcomingMeetings"
  > {
  profile: Pick<MemberDashboardData["profile"], "firstName" | "name" | "playaName" | "homeCity" | "bio">;
}
export interface MemberDashboardProps {
  data: MemberDashboardView | null;
  /** Format meeting instants in the camp timezone; date-only important dates keep their calendar day. */
  formatMeetingDate?: (value: string) => string;
  readiness?: { title?: string; percent: number; sections: DashboardChecklistSection[] };
  gettingStarted?: { title?: string; items: DashboardChecklistItem[]; suggestions?: DashboardChecklistItem[] };
  links: { profile?: string; shifts?: string; dates?: string; meetings?: string; documents?: string };
  modules?: Partial<
    Record<"profile" | "shifts" | "dates" | "meetings" | "gettingStarted" | "readiness" | "documents", boolean>
  >;
  copy?: Partial<MemberDashboardCopy>;
  header?: ReactNode;
  profileSummary?: ReactNode;
  profileAvatar?: ReactNode;
  afterGettingStarted?: ReactNode;
  afterReadiness?: ReactNode;
  footer?: ReactNode;
  /** The host supplies the API-selected action; this component never selects a gate. */
  nextAction?: ReactNode;
  className?: string;
  loading?: boolean;
  error?: string;
  retry?: ReactNode;
}
const DEFAULT_COPY: MemberDashboardCopy = {
  welcome: "Welcome back",
  subtitle: "Here's your camp status",
  shiftsTitle: "Shifts",
  shiftsAction: "View shifts",
  datesTitle: "Next Up",
  datesAction: "View all →",
  emptyDates: "No upcoming dates",
  meetingsTitle: "Upcoming Meetings",
  meetingsAction: "View all",
  documentsTitle: "Documents Needed",
  documentsAction: "View Documents",
  profileTitle: "Your profile",
  profileAction: "Edit profile",
  attendanceLabel: "years attended",
  emptyPlayaName: "No playa name yet",
  emptyCity: "No city yet",
  emptyBio: "No bio yet",
  emptyAttendance: "No years attended yet",
  camper: "camper",
  upcomingCount: "{count} upcoming",
  mandatoryMeetings: "You have {count} mandatory meeting{plural} that need your RSVP",
  rsvpAction: "RSVP now",
  rsvpLabel: "RSVP",
  requiredMeeting: "Required",
  rsvped: "RSVPed",
  loading: "Loading camp status…",
  unavailable: "Camp status is unavailable. Please try again.",
  pendingDocuments: "You have {count} document{plural} that need your attention.",
  suggestionsTitle: "Suggestions",
  gettingStartedTitle: "Getting Started",
  readinessTitle: "Camp Readiness",
  completeCount: "{complete}/{total} complete",
};
export interface MemberProfileSummaryProps {
  profile: MemberDashboardView["profile"];
  yearsAttended: number[];
  href?: string;
  avatar?: ReactNode;
  copy?: Partial<MemberDashboardCopy>;
}
function formatDate(value: string, dateOnly = false) {
  return new Date(dateOnly ? `${value}T00:00:00` : value).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
export function MemberProfileSummary({
  profile,
  yearsAttended,
  href,
  avatar,
  copy: overrides,
}: MemberProfileSummaryProps) {
  const copy = { ...DEFAULT_COPY, ...overrides };
  const displayName = profile.playaName || profile.firstName || profile.name || copy.profileTitle;
  const years = [...yearsAttended].sort((a, b) => b - a);
  return (
    <section aria-label={copy.profileTitle}>
      <Card noPadding>
        <div className="card-body">
          <div className="flex items-start gap-3">
            {avatar ?? (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-base-200"
                aria-hidden="true"
              >
                {displayName.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-bold">{displayName}</h2>
                {years.length > 0 && (
                  <span
                    className="badge badge-warning badge-sm gap-1"
                    title={`${years.length} ${copy.attendanceLabel}`}
                  >
                    <Flame aria-hidden="true" className="h-3 w-3" />
                    {years.length}
                  </span>
                )}
              </div>
              {profile.playaName ? (
                <p className="text-base-content/60 text-xs">{profile.name}</p>
              ) : (
                <p className="text-base-content/40 text-xs italic">{copy.emptyPlayaName}</p>
              )}
            </div>
            {href && (
              <a href={href} className="btn btn-ghost btn-xs btn-square" aria-label={copy.profileAction}>
                <Pencil aria-hidden="true" className="h-3 w-3" />
              </a>
            )}
          </div>
          <div className="flex items-center gap-1 text-xs">
            <MapPin aria-hidden="true" className="h-3 w-3 text-base-content/60" />
            <span className={profile.homeCity ? "text-base-content/80" : "text-base-content/40 italic"}>
              {profile.homeCity || copy.emptyCity}
            </span>
          </div>
          <p className={profile.bio ? "line-clamp-2 text-xs" : "text-base-content/40 text-xs italic"}>
            {profile.bio || copy.emptyBio}
          </p>
          {years.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {years.slice(0, 4).map((year) => (
                <span key={year} className="badge badge-outline badge-xs">
                  {year}
                </span>
              ))}
              {years.length > 4 && <span className="badge badge-ghost badge-xs">+{years.length - 4}</span>}
            </div>
          ) : (
            <p className="text-base-content/40 text-xs italic">{copy.emptyAttendance}</p>
          )}
        </div>
      </Card>
    </section>
  );
}
/** Presents public dashboard data and host-mapped readiness without evaluating gate policy. */
export function MemberDashboard({
  data,
  readiness,
  gettingStarted,
  links,
  modules = {},
  copy: overrides,
  header,
  profileSummary,
  profileAvatar,
  afterGettingStarted,
  afterReadiness,
  footer,
  nextAction,
  className,
  loading,
  formatMeetingDate,
  error,
  retry,
}: MemberDashboardProps) {
  const copy = { ...DEFAULT_COPY, ...overrides };
  if (loading)
    return (
      <div role="status" aria-busy="true" className={className}>
        {copy.loading}
      </div>
    );
  if (error || !data)
    return (
      <div role="alert" className={className}>
        <p>{error || copy.unavailable}</p>
        {retry}
      </div>
    );
  const mandatoryMeetings = data.upcomingMeetings.filter((meeting) => meeting.isMandatory && !meeting.hasRsvped);
  const pending = data.pendingDocuments.length;
  return (
    <div className={cn("space-y-8", className)}>
      {header ?? (
        <header className="overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
          <h1 className="font-bold text-3xl">
            {copy.welcome}, {data.profile.firstName || data.profile.name?.split(" ")[0] || copy.camper}!
          </h1>
          <p className="text-base-content/60">{copy.subtitle}</p>
        </header>
      )}
      {nextAction}
      {modules.meetings !== false && mandatoryMeetings.length > 0 && (
        <div className="alert alert-warning">
          <AlertTriangle aria-hidden="true" className="h-5 w-5" />
          <div>
            <p className="font-medium">
              {copy.mandatoryMeetings
                .replace("{count}", String(mandatoryMeetings.length))
                .replace("{plural}", mandatoryMeetings.length === 1 ? "" : "s")}
            </p>
            {links.meetings && (
              <a href={links.meetings} className="link text-sm">
                {copy.rsvpAction}
              </a>
            )}
          </div>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {modules.profile !== false && (
          <div className="md:col-span-2">
            {profileSummary ?? (
              <MemberProfileSummary
                profile={data.profile}
                yearsAttended={data.yearsAttended}
                href={links.profile}
                avatar={profileAvatar}
                copy={copy}
              />
            )}
          </div>
        )}
        {modules.shifts !== false && (
          <section aria-label={copy.shiftsTitle}>
            <Card noPadding>
              <div className="card-body">
                <div className="flex flex-row items-center justify-between pb-2">
                  <h2 className="font-medium text-sm">{copy.shiftsTitle}</h2>
                  <Calendar aria-hidden="true" className="h-4 w-4 text-base-content/60" />
                </div>
                <p className="font-bold text-2xl">
                  {copy.upcomingCount.replace("{count}", String(data.upcomingShiftCount))}
                </p>
                {links.shifts && (
                  <a href={links.shifts} className="link link-primary h-auto p-0 text-sm">
                    {copy.shiftsAction}
                  </a>
                )}
              </div>
            </Card>
          </section>
        )}
        {modules.dates !== false && (
          <section aria-label={copy.datesTitle}>
            <Card noPadding>
              <div className="card-body">
                <h2 className="font-medium text-sm">{copy.datesTitle}</h2>
                {data.importantDates[0] ? (
                  <>
                    <p className="font-bold text-lg">
                      <time dateTime={data.importantDates[0].date}>
                        {formatDate(data.importantDates[0].date, true)}
                      </time>
                    </p>
                    <p className="text-base-content/60 text-sm">{data.importantDates[0].title}</p>
                    {links.dates && (
                      <a href={links.dates} className="text-primary text-xs hover:underline">
                        {copy.datesAction}
                      </a>
                    )}
                  </>
                ) : (
                  <p className="text-base-content/60 text-sm">{copy.emptyDates}</p>
                )}
              </div>
            </Card>
          </section>
        )}
      </div>
      {modules.meetings !== false && data.upcomingMeetings.length > 0 && (
        <section aria-label={copy.meetingsTitle}>
          <Card noPadding>
            <div className="card-body">
              <div className="flex items-center justify-between">
                <h2 className="card-title flex items-center gap-2 text-base">
                  <Calendar aria-hidden="true" className="h-5 w-5 text-primary" />
                  {copy.meetingsTitle}
                </h2>
                {links.meetings && (
                  <a href={links.meetings} className="link link-primary text-sm">
                    {copy.meetingsAction}
                  </a>
                )}
              </div>
              <div className="mt-2 space-y-2">
                {data.upcomingMeetings.map((meeting) => (
                  <div
                    key={meeting.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-base-200 px-3 py-2"
                  >
                    <div>
                      <span className="text-sm">{meeting.title}</span>
                      <p className="text-base-content/50 text-xs">
                        <time dateTime={meeting.earliestDate}>
                          {formatMeetingDate
                            ? formatMeetingDate(meeting.earliestDate)
                            : formatDate(meeting.earliestDate)}
                        </time>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {meeting.isMandatory && (
                        <span className="badge badge-error badge-xs">{copy.requiredMeeting}</span>
                      )}
                      {meeting.hasRsvped ? (
                        <span className="badge badge-success badge-xs gap-1">
                          <Check aria-hidden="true" className="h-2.5 w-2.5" />
                          {copy.rsvped}
                        </span>
                      ) : (
                        links.meetings && (
                          <a href={links.meetings} className="badge badge-outline badge-xs">
                            {copy.rsvpLabel}
                          </a>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </section>
      )}
      {modules.gettingStarted !== false &&
        gettingStarted &&
        gettingStarted.items.some((item) => item.status !== "complete") && (
          <section aria-label={gettingStarted.title ?? copy.gettingStartedTitle}>
            <Card noPadding>
              <div className="card-body">
                <div className="flex items-center justify-between">
                  <h2 className="card-title text-lg">{gettingStarted.title ?? copy.gettingStartedTitle}</h2>
                  <span className="text-base-content/60 text-sm">
                    {copy.completeCount
                      .replace(
                        "{complete}",
                        String(gettingStarted.items.filter((item) => item.status === "complete").length),
                      )
                      .replace("{total}", String(gettingStarted.items.length))}
                  </span>
                </div>
                <DashboardChecklist items={gettingStarted.items} />
                {gettingStarted.suggestions && gettingStarted.suggestions.length > 0 && (
                  <>
                    <h3 className="divider text-base-content/40 text-sm">{copy.suggestionsTitle}</h3>
                    <DashboardChecklist items={gettingStarted.suggestions} showStatus={false} variant="suggestion" />
                  </>
                )}
              </div>
            </Card>
          </section>
        )}
      {afterGettingStarted}
      {modules.readiness !== false && readiness && readiness.percent < 100 && (
        <section aria-label={readiness.title ?? copy.readinessTitle}>
          <Card noPadding>
            <div className="card-body">
              <div className="flex items-center justify-between pb-3">
                <h2 className="card-title text-lg">{readiness.title ?? copy.readinessTitle}</h2>
                <span className="font-bold text-2xl">{readiness.percent}%</span>
              </div>
              <progress
                aria-label={readiness.title ?? copy.readinessTitle}
                className={`progress w-full ${readiness.percent >= 50 ? "progress-warning" : "progress-error"}`}
                value={readiness.percent}
                max={100}
              />
              <div className="mt-4 space-y-6">
                {readiness.sections
                  .filter((section) => section.items.some((item) => item.status !== "complete"))
                  .map((section) => (
                    <div key={section.id}>
                      <div className="flex items-center justify-between">
                        <h3 className="font-medium text-sm">{section.title}</h3>
                        <span className="badge badge-sm badge-ghost">
                          {section.items.filter((item) => item.status === "complete").length}/{section.items.length}
                        </span>
                      </div>
                      <DashboardChecklist
                        items={section.items.filter((item) => item.status !== "complete")}
                        variant="readiness"
                      />
                    </div>
                  ))}
              </div>
            </div>
          </Card>
        </section>
      )}
      {afterReadiness}
      {footer}
      {modules.documents !== false && pending > 0 && (
        <section aria-label={copy.documentsTitle}>
          <Card noPadding>
            <div className="card-body">
              <h2 className="card-title flex items-center gap-2">
                <FileText aria-hidden="true" className="h-5 w-5" />
                {copy.documentsTitle}
              </h2>
              <p className="mb-4 text-base-content/60">
                {copy.pendingDocuments
                  .replace("{count}", String(pending))
                  .replace("{plural}", pending === 1 ? "" : "s")}
              </p>
              {links.documents && (
                <a href={links.documents} className="btn btn-primary">
                  {copy.documentsAction}
                </a>
              )}
            </div>
          </Card>
        </section>
      )}
    </div>
  );
}
