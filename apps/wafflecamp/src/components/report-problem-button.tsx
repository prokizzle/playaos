"use client";

import * as Sentry from "@sentry/nextjs";

/**
 * Opens Sentry's crash-report dialog so the user can describe what they were doing.
 * The report is attached to the given error event. Renders nothing without one
 * (Sentry is production-only, so dev and dropped events have no id).
 */
export function ReportProblemButton({ eventId, className }: { eventId: string | undefined; className?: string }) {
  if (!eventId) return null;

  return (
    <button type="button" className={className} onClick={() => Sentry.showReportDialog({ eventId })}>
      Report this problem
    </button>
  );
}
