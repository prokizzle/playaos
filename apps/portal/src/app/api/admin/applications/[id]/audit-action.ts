import type { ApplicationAuditAction } from "@playa-os/portal-data/contracts/application-audit-actions";

/** The actions `POST /api/admin/applications/[id]` accepts. */
export const ADMIN_APPLICATION_ACTIONS = [
  "approve",
  "reject",
  "waitlist",
  "send_interview_invite",
  "mark_interviewed",
  "add_note",
] as const;

export type AdminApplicationAction = (typeof ADMIN_APPLICATION_ACTIONS)[number];

/**
 * The audit action each request action records. The request names are verbs; the audit log keeps
 * the canonical past-tense values that `application_audit_logs_action_check` allows. Writing the
 * request name failed the CHECK, and with the audit insert in the mutation transaction that rolled
 * the whole change back (playa-0i3qp.11.2.33). Exhaustive, so a new request action must choose one.
 */
export const AUDIT_ACTION_FOR: Record<AdminApplicationAction, ApplicationAuditAction> = {
  approve: "approved",
  reject: "rejected",
  waitlist: "waitlisted",
  send_interview_invite: "interview_invite_sent",
  mark_interviewed: "interview_completed",
  add_note: "note_added",
};
