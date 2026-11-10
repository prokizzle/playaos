"use client";

import {
  APPLICATION_AUDIT_ACTION_LABELS,
  type ApplicationAuditAction,
} from "@playa-os/portal-data/contracts/application-audit-actions";
import { type AdminActivityEntry, AdminActivityFeed } from "@playaos/ui-default";
import { formatDistanceToNow } from "date-fns";
import {
  CalendarClock,
  CheckCircle,
  ClipboardCheck,
  Clock,
  Flag,
  Mail,
  MailOpen,
  MessageSquare,
  Send,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";

import type { ActivityItem } from "../message-actions";

// Exhaustive over the contract (PLA-980): a new action fails to typecheck here rather
// than quietly falling back to the generic icon.
const actionIcons: Record<ApplicationAuditAction, React.ReactNode> = {
  status_changed: <CheckCircle className="h-4 w-4" />,
  note_added: <MessageSquare className="h-4 w-4" />,
  message_sent: <Send className="h-4 w-4" />,
  message_received: <MailOpen className="h-4 w-4" />,
  approved: <UserCheck className="h-4 w-4 text-success" />,
  rejected: <UserX className="h-4 w-4 text-error" />,
  waitlisted: <Clock className="h-4 w-4 text-warning" />,
  interview_invite_sent: <Mail className="h-4 w-4" />,
  interview_scheduled_manually: <CalendarClock className="h-4 w-4" />,
  interview_completed: <ClipboardCheck className="h-4 w-4 text-success" />,
  interviewer_assigned: <UserPlus className="h-4 w-4" />,
  red_flag_added: <Flag className="h-4 w-4 text-error" />,
  referrer_updated: <UserPlus className="h-4 w-4" />,
};

// Labels come from the contract so a new action cannot render as a raw key, and so the
// feed cannot drift from the CHECK constraint the way it did before PLA-980.
// Indexed with a raw string from the database, so the lookup is genuinely partial —
// annotating it as total would promise a hit that Record<string, T> cannot deliver. The
// call sites below already fall back.
const actionLabels: Partial<Record<string, string>> = APPLICATION_AUDIT_ACTION_LABELS;
const actionIconsByKey: Partial<Record<string, React.ReactNode>> = actionIcons;

interface ActivityFeedProps {
  items: ActivityItem[];
  /** The feed could not be read; say so instead of showing an empty feed. */
  loadError?: boolean;
}

// Audit rows from before PLA-93 only stored `interviewer_id` / `previous_interviewer_id`,
// with no `_name` field — falling back to "Unassigned" for those would misreport a real
// (but unnamed) interviewer as no interviewer at all.
function resolveInterviewerLabel(id: unknown, name: unknown): string {
  if (name) return String(name);
  if (id) return "Interviewer";
  return "Unassigned";
}

export function ActivityFeed({ items, loadError = false }: ActivityFeedProps) {
  const entries: AdminActivityEntry[] = items.map((item) => ({
    id: item.id,
    timestamp: item.timestamp,
    label:
      item.type === "message"
        ? item.direction === "inbound"
          ? "Reply received"
          : "Message sent"
        : actionLabels[item.action || ""] || item.action || "Unknown activity",
    actor:
      item.type === "message" && item.direction === "inbound" ? `From: ${item.from_email}` : `By: ${item.actor_name}`,
    subject: item.type === "message" ? item.subject : undefined,
    body: item.type === "message" ? item.body : undefined,
    icon:
      item.type === "message" ? (
        item.direction === "inbound" ? (
          <MailOpen className="h-4 w-4" />
        ) : (
          <Send className="h-4 w-4" />
        )
      ) : (
        actionIconsByKey[item.action || ""] || <CheckCircle className="h-4 w-4" />
      ),
    details: item.type === "audit" ? <AuditDetails item={item} /> : undefined,
  }));
  return (
    <AdminActivityFeed
      entries={entries}
      error={loadError ? "Couldn't load activity. Refresh to try again." : null}
      formatDate={(timestamp) => formatDistanceToNow(new Date(timestamp), { addSuffix: true })}
    />
  );
}
function AuditDetails({ item }: { item: ActivityItem }) {
  return (
    <>
      {item.details && Object.keys(item.details).length > 0 && (
        <div className="mt-1 text-base-content/60 text-sm">
          {item.action === "status_changed" && (
            <span>
              {String(item.details.old_status)} → {String(item.details.new_status)}
            </span>
          )}
          {item.action === "rejected" && item.details.reason ? (
            <span>Reason: {String(item.details.reason)}</span>
          ) : null}
          {item.action === "interviewer_assigned" && (
            <span>
              {item.details.previous_interviewer_id
                ? `${resolveInterviewerLabel(item.details.previous_interviewer_id, item.details.previous_interviewer_name)} → ${resolveInterviewerLabel(item.details.interviewer_id, item.details.interviewer_name)}`
                : resolveInterviewerLabel(item.details.interviewer_id, item.details.interviewer_name)}
            </span>
          )}
        </div>
      )}
    </>
  );
}
