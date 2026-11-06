import type { ReactNode } from "react";

import type { MemberShiftView, Shift } from "@playaos/api-client";
import { Users } from "lucide-react";

import { cn } from "./lib/cn.js";

export interface MemberShiftScheduleCopy {
  title: string;
  description: string;
  upcomingTitle: string;
  pastTitle: string;
  emptyUpcoming: string;
  emptySchedule: string;
  emptyScheduleHelp: string;
  workingWith: string;
  workedWith: string;
  unknownStatus: string;
}
export interface MemberShiftScheduleProps {
  /** The schedule only; the resolved scope (`year`, `eventId`) is not rendered, so hosts need not supply it. */
  data: Pick<MemberShiftView, "arrivalDate" | "departureDate" | "shifts">;
  /** Camp-local date supplied by the host, separate from the camp's active year. */
  today: string;
  copy?: Partial<MemberShiftScheduleCopy>;
  pastLimit?: number;
  className?: string;
  formatDate?: (date: string, section: "upcoming" | "past") => ReactNode;
  renderShiftActions?: (shift: MemberShiftView["shifts"][number]) => ReactNode;
}
const DEFAULT_COPY: MemberShiftScheduleCopy = {
  title: "My Shifts",
  description: "View your assigned shifts and who you're working with",
  upcomingTitle: "Upcoming Shifts",
  pastTitle: "Past Shifts",
  emptyUpcoming: "No upcoming shifts assigned.",
  emptySchedule: "You don't have any shifts assigned yet.",
  emptyScheduleHelp: "Shifts will be assigned by camp organizers.",
  workingWith: "Working with:",
  workedWith: "Worked with:",
  unknownStatus: "Status unavailable",
};

function dateLabel(date: string, section: "upcoming" | "past" = "upcoming") {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...(section === "upcoming" ? ({ weekday: "long", month: "long", day: "numeric" } as const) : {}),
  });
}

/** Display only: publication, ownership, eligibility and capacity remain service decisions. */
export function MemberShiftSchedule({
  data,
  today,
  copy: overrides,
  pastLimit = 10,
  className,
  formatDate = dateLabel,
  renderShiftActions,
}: MemberShiftScheduleProps) {
  const copy = { ...DEFAULT_COPY, ...overrides };
  const upcoming = data.shifts
    .filter((shift) => shift.shiftDate >= today)
    .sort((a, b) => a.shiftDate.localeCompare(b.shiftDate) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  const past = data.shifts
    .filter((shift) => shift.shiftDate < today)
    .sort((a, b) => b.shiftDate.localeCompare(a.shiftDate) || (b.startTime ?? "").localeCompare(a.startTime ?? ""))
    .slice(0, Math.max(0, pastLimit));
  const renderShift = (shift: MemberShiftView["shifts"][number], section: "upcoming" | "past") => (
    <li key={shift.signupId} className={section === "upcoming" ? "rounded border p-4" : "rounded bg-base-200/50 p-3"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className={section === "upcoming" ? "font-medium text-lg" : "font-medium"}>{shift.shiftTypeName}</h3>
          <p className="text-base-content/60">
            <time dateTime={shift.shiftDate}>{formatDate(shift.shiftDate, section)}</time>
          </p>
          {section === "upcoming" && (shift.startTime || shift.endTime) && (
            <p className="text-base-content/60 text-sm">
              {shift.startTime?.slice(0, 5)} - {shift.endTime?.slice(0, 5)}
            </p>
          )}
        </div>
        <span
          className={cn(
            "badge",
            section === "upcoming"
              ? "badge-primary"
              : shift.status === "completed"
                ? "badge-success"
                : "badge-secondary",
          )}
        >
          {shift.status ?? copy.unknownStatus}
        </span>
      </div>
      {shift.coworkers.length > 0 && (
        <div className={section === "upcoming" ? "mt-3 border-t pt-3" : "mt-1"}>
          <p className="flex flex-wrap items-center gap-2 text-base-content/70 text-sm">
            <Users aria-hidden="true" className="h-4 w-4" />
            <span>{section === "upcoming" ? copy.workingWith : copy.workedWith}</span>
            <span className="font-medium">{shift.coworkers.join(", ")}</span>
          </p>
        </div>
      )}
      {renderShiftActions?.(shift)}
    </li>
  );
  return (
    <div className={cn("space-y-6", className)}>
      <header>
        <h1 className="font-bold text-2xl">{copy.title}</h1>
        <p className="text-base-content/60">{copy.description}</p>
      </header>
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{copy.upcomingTitle}</h2>
          {upcoming.length ? (
            <ul className="space-y-3">{upcoming.map((shift) => renderShift(shift, "upcoming"))}</ul>
          ) : (
            <p className="text-base-content/60">{copy.emptyUpcoming}</p>
          )}
        </div>
      </section>
      {past.length > 0 && (
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">{copy.pastTitle}</h2>
            <ul className="space-y-2">{past.map((shift) => renderShift(shift, "past"))}</ul>
          </div>
        </section>
      )}
      {data.shifts.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center">
          <p className="text-base-content/60">{copy.emptySchedule}</p>
          <p className="mt-1 text-base-content/60 text-sm">{copy.emptyScheduleHelp}</p>
        </div>
      )}
    </div>
  );
}

export interface MemberShiftOpportunityCardProps {
  shift: Pick<Shift, "id" | "shiftDate" | "startTime" | "endTime" | "shiftType">;
  capacity?: { filled: number; max: number | null };
  action?: ReactNode;
  status?: ReactNode;
  className?: string;
  formatDate?: (date: string) => ReactNode;
  copy?: Partial<{ filledLabel: string; unknownCapacity: string; unknownShiftType: string }>;
}
export function MemberShiftOpportunityCard({
  shift,
  capacity,
  action,
  status,
  className,
  formatDate = dateLabel,
  copy,
}: MemberShiftOpportunityCardProps) {
  return (
    <article className={cn("card border border-base-300 bg-base-100", className)}>
      <div className="card-body">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="card-title text-base">{shift.shiftType?.name ?? copy?.unknownShiftType ?? "Shift"}</h2>
            <p className="text-base-content/60 text-sm">
              <time dateTime={shift.shiftDate}>{formatDate(shift.shiftDate)}</time>
              {(shift.startTime || shift.endTime) && (
                <>
                  {" "}
                  · {shift.startTime?.slice(0, 5)} - {shift.endTime?.slice(0, 5)}
                </>
              )}
            </p>
            {shift.shiftType?.description && (
              <p className="mt-1 text-base-content/70 text-sm">{shift.shiftType.description}</p>
            )}
            {status}
          </div>
          {action}
        </div>
        {capacity &&
          (capacity.max === null ? (
            <p className="text-base-content/60 text-xs">{copy?.unknownCapacity ?? "Capacity unavailable"}</p>
          ) : (
            <>
              {capacity.max > 0 && (
                <progress
                  aria-label={copy?.filledLabel ?? "Slots filled"}
                  className="progress progress-primary"
                  value={capacity.filled}
                  max={capacity.max}
                />
              )}
              <p className="text-base-content/40 text-xs">
                {capacity.filled}/{capacity.max} {copy?.filledLabel ?? "slots filled"}
              </p>
            </>
          ))}
      </div>
    </article>
  );
}
