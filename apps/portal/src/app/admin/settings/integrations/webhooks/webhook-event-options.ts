/**
 * Event filter options offered in the webhook admin UI. The empty value means
 * "all events" (stored as an empty `event_filters` array). More event types are
 * added here as the delivery pipeline (Slice 2) starts emitting them.
 */
export const WEBHOOK_EVENT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "All events" },
  { value: "application.status_changed", label: "application.status_changed" },
];
