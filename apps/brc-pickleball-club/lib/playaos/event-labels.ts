// lib/playaos/event-labels.ts
// Shared event-type display labels + status formatters.
// Cannot live in application.ts (server-only) because client DataTable
// components also need them.
import type { ApplicationEvent } from "./application";

export const EVENT_LABEL: Record<ApplicationEvent["type"], string> = {
  approved: "Approved",
  waitlisted: "Waitlisted",
  rejected: "Rejected",
  message_sent: "Message Sent",
  message_received: "Message Received",
  interview_invite_sent: "Interview Invitation Sent",
  interview_scheduled_manually: "Interview Scheduled",
  interview_completed: "Interview Completed",
  interviewer_assigned: "Interviewer Assigned",
  red_flag_added: "Red Flag Added",
  referrer_updated: "Referrer Updated",
  status_change: "Status",
  note_added: "Note",
  tags_updated: "Tags",
  score_set: "Score",
};

/** Humanize a snake_case status string (e.g. "invite_sent" → "Invite Sent"). */
export function statusLabel(s: string | null | undefined): string {
  if (!s) return "—";
  return s
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
