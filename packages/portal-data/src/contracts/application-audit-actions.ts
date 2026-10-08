import { ContractError } from "./index";

/**
 * Actions recordable on `application_audit_logs` (PLA-980).
 *
 * SINGLE SOURCE OF TRUTH. This list previously existed in three places that drifted
 * apart: a CHECK constraint in the baseline dump, the `action:` literals at the insert
 * sites, and the icon/label maps in the admin activity feed.
 *
 * The drift was not cosmetic. Five values the code writes were absent from the CHECK, and
 * because the audit insert shares a transaction with the state change it guards, every
 * such write aborted the whole transaction — waitlisting an application, adding a red
 * flag, assigning an interviewer, completing an interview, and manual interview
 * scheduling all failed outright in production. Nothing surfaced it: the rollback is
 * clean, so there is no orphaned row to notice and the admin sees only a generic error.
 *
 * Adding an action means adding it HERE and shipping a migration that widens the CHECK.
 * `application-audit-actions.constraint.test.ts` fails when the two disagree.
 */
export const APPLICATION_AUDIT_ACTIONS = [
  "status_changed",
  "note_added",
  "message_sent",
  "message_received",
  "approved",
  "rejected",
  "waitlisted",
  "interview_invite_sent",
  "interview_scheduled_manually",
  "interview_completed",
  "interviewer_assigned",
  "red_flag_added",
  "referrer_updated",
] as const;

export type ApplicationAuditAction = (typeof APPLICATION_AUDIT_ACTIONS)[number];

const ACTION_SET = new Set<string>(APPLICATION_AUDIT_ACTIONS);

/** Human labels for the admin activity feed. Exhaustive by construction — a new action
 *  without a label fails to typecheck. */
export const APPLICATION_AUDIT_ACTION_LABELS: Record<ApplicationAuditAction, string> = {
  status_changed: "Status changed",
  note_added: "Note added",
  message_sent: "Message sent",
  message_received: "Reply received",
  approved: "Application approved",
  rejected: "Application rejected",
  waitlisted: "Application waitlisted",
  interview_invite_sent: "Vibe check invite sent",
  interview_scheduled_manually: "Vibe check scheduled manually",
  interview_completed: "Vibe check completed",
  interviewer_assigned: "Interviewer assigned",
  red_flag_added: "Red flag added",
  referrer_updated: "Referrer updated",
};

export function isApplicationAuditAction(value: unknown): value is ApplicationAuditAction {
  return typeof value === "string" && ACTION_SET.has(value);
}

/**
 * Narrow an action for insert. Throws rather than letting an unknown value reach the
 * database, where the CHECK would abort the surrounding transaction and roll back the
 * state change the audit entry was recording.
 */
export function requireApplicationAuditAction(value: string): ApplicationAuditAction {
  if (!isApplicationAuditAction(value)) {
    throw new ContractError(
      `Unknown application audit action "${value}". Add it to APPLICATION_AUDIT_ACTIONS and widen the application_audit_logs_action_check constraint in the same change.`,
      "precondition",
    );
  }
  return value;
}
