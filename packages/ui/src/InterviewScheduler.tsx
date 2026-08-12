"use client";

import { useId, useState } from "react";

import { useForm } from "@tanstack/react-form";

export interface InterviewSchedulerInterviewer {
  id: string;
  name: string;
  isActive: boolean;
}

export interface InterviewSchedulerScheduleInput {
  interviewerId: string;
  startsAt: string;
  endsAt: string;
  /**
   * IANA timezone the start/end times should be interpreted in. The headless
   * layer defaults to the rendering browser's timezone (i.e., the admin's
   * timezone). Callers that know the applicant's preferred timezone should
   * pass it explicitly via the `defaultTimezone` prop.
   */
  timezone: string;
}

export interface InterviewSchedulerResult {
  success: boolean;
  error?: string;
}

export interface InterviewSchedulerExistingBooking {
  startsAt: string;
  interviewerName: string;
  /** IANA timezone the existing booking was scheduled in, for a labeled display (PLA-93). */
  timezone?: string;
}

export interface InterviewSchedulerClassNames {
  root?: string;
  fieldset?: string;
  legend?: string;
  label?: string;
  select?: string;
  input?: string;
  helper?: string;
  error?: string;
  actions?: string;
  submitButton?: string;
  cancelButton?: string;
  banner?: string;
}

export interface InterviewSchedulerProps {
  /** Active interviewer roster for the org. */
  interviewers: InterviewSchedulerInterviewer[];
  /** Optional pre-selected interviewer (from `application.assignedInterviewerId`). */
  defaultInterviewerId?: string | null;
  /** Default interview length, in minutes. Defaults to 60. */
  defaultDurationMinutes?: number;
  /**
   * IANA timezone passed through to `onSchedule`. Defaults to the rendering
   * browser's timezone (admin's TZ in the typical admin-schedule flow). Pass
   * the applicant's timezone if known.
   */
  defaultTimezone?: string;
  /** If an interview is already scheduled, surface it so admins know they're rescheduling. */
  existingBooking?: InterviewSchedulerExistingBooking | null;
  /** Submit handler. Receives ISO start/end + the resolved timezone. */
  onSchedule: (input: InterviewSchedulerScheduleInput) => Promise<InterviewSchedulerResult> | InterviewSchedulerResult;
  /** Optional cancel handler — only renders the Cancel button if provided. */
  onCancel?: () => void;
  /** Disable all inputs and buttons. */
  disabled?: boolean;
  /** Per-slot class overrides applied by themed layers. */
  classNames?: InterviewSchedulerClassNames;
}

const DEFAULT_DURATION_OPTIONS = [30, 45, 60, 90, 120];

function resolveBrowserTimezone(): string {
  if (typeof Intl === "undefined") return "UTC";
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  } catch {
    return "UTC";
  }
}

/** Renders in `timezone` with a zone-name label (PLA-93) when provided, browser-local otherwise. */
function formatExistingBookingForDisplay(iso: string, timezone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  };
  if (timezone) {
    try {
      // "en-US" (not `undefined`) keeps the format deterministic once we're already
      // overriding the zone — admins in different locales see the same label, and it
      // stops the rendered string from depending on the reader's/test runner's locale.
      return d.toLocaleString("en-US", { ...options, timeZone: timezone, timeZoneName: "short" });
    } catch {
      // Invalid IANA timezone string — fall through to browser-local, no zone label.
    }
  }
  return d.toLocaleString(undefined, options);
}

/**
 * Headless interview scheduler. Renders a small TanStack-Form-backed
 * form: pick an interviewer, a date, a time, and a duration.
 *
 * Composes plain HTML (`<select>`, `<input type="date">`, `<input type="time">`)
 * so each themed layer can supply its own DaisyUI / PlayaOS-brand classes
 * via the `classNames` slot props. The headless layer applies no styling.
 *
 * Used by the admin "Schedule Interview Manually" panel and is the
 * foundation for the external-camp admin API hook in PLA-489.
 */
export function InterviewScheduler({
  interviewers,
  defaultInterviewerId,
  defaultDurationMinutes = 60,
  defaultTimezone,
  existingBooking,
  onSchedule,
  onCancel,
  disabled = false,
  classNames = {},
}: InterviewSchedulerProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const baseId = useId();
  const interviewerInputId = `${baseId}-interviewer`;
  const dateInputId = `${baseId}-date`;
  const timeInputId = `${baseId}-time`;
  const durationInputId = `${baseId}-duration`;

  const form = useForm({
    defaultValues: {
      interviewerId: defaultInterviewerId ?? "",
      date: "",
      time: "",
      durationMinutes: defaultDurationMinutes,
    },
    onSubmit: async ({ value }) => {
      setSubmitError(null);
      if (!value.interviewerId || !value.date || !value.time) {
        setSubmitError("All fields are required");
        return;
      }
      const startsAt = new Date(`${value.date}T${value.time}`);
      if (Number.isNaN(startsAt.getTime())) {
        setSubmitError("Invalid date/time");
        return;
      }
      const endsAt = new Date(startsAt.getTime() + value.durationMinutes * 60_000);
      const tz = defaultTimezone ?? resolveBrowserTimezone();
      const result = await onSchedule({
        interviewerId: value.interviewerId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        timezone: tz,
      });
      if (!result.success) {
        setSubmitError(result.error ?? "Failed to schedule");
      } else {
        form.reset();
      }
    },
  });

  const isRescheduling = !!existingBooking;
  const activeInterviewers = interviewers.filter((i) => i.isActive);

  return (
    <fieldset className={classNames.fieldset} disabled={disabled || form.state.isSubmitting}>
      <legend className={classNames.legend}>{isRescheduling ? "Reschedule Interview" : "Schedule Interview"}</legend>
      <form
        className={classNames.root}
        onSubmit={(e) => {
          e.preventDefault();
          form.handleSubmit();
        }}
      >
        {isRescheduling && existingBooking && (
          <p className={classNames.banner}>
            Currently scheduled with {existingBooking.interviewerName} on{" "}
            {formatExistingBookingForDisplay(existingBooking.startsAt, existingBooking.timezone)}. Confirming below
            cancels that booking and creates a new one.
          </p>
        )}

        <form.Field name="interviewerId">
          {(field) => (
            <div>
              <label className={classNames.label} htmlFor={interviewerInputId}>
                Interviewer
              </label>
              <select
                id={interviewerInputId}
                className={classNames.select}
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
              >
                <option value="">— Select —</option>
                {activeInterviewers.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </form.Field>

        <form.Field name="date">
          {(field) => (
            <div>
              <label className={classNames.label} htmlFor={dateInputId}>
                Date
              </label>
              <input
                id={dateInputId}
                type="date"
                className={classNames.input}
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
              />
            </div>
          )}
        </form.Field>

        <form.Field name="time">
          {(field) => (
            <div>
              <label className={classNames.label} htmlFor={timeInputId}>
                Time
              </label>
              <input
                id={timeInputId}
                type="time"
                className={classNames.input}
                name={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
              />
            </div>
          )}
        </form.Field>

        <form.Field name="durationMinutes">
          {(field) => (
            <div>
              <label className={classNames.label} htmlFor={durationInputId}>
                Duration (minutes)
              </label>
              <select
                id={durationInputId}
                className={classNames.select}
                name={field.name}
                value={String(field.state.value)}
                onChange={(e) => field.handleChange(Number(e.target.value))}
                onBlur={field.handleBlur}
              >
                {DEFAULT_DURATION_OPTIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins}
                  </option>
                ))}
              </select>
            </div>
          )}
        </form.Field>

        {submitError && (
          <p className={classNames.error} role="alert">
            {submitError}
          </p>
        )}

        <div className={classNames.actions}>
          <button type="submit" className={classNames.submitButton} disabled={form.state.isSubmitting}>
            {isRescheduling ? "Reschedule" : "Schedule"}
          </button>
          {onCancel && (
            <button type="button" className={classNames.cancelButton} onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>
    </fieldset>
  );
}
