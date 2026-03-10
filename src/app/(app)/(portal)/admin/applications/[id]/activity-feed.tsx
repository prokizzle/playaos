"use client";

import { formatDistanceToNow } from "date-fns";
import { CheckCircle, Mail, MailOpen, MessageSquare, Send, UserCheck, UserX } from "lucide-react";

import type { ActivityItem } from "../message-actions";

const actionIcons: Record<string, React.ReactNode> = {
  status_changed: <CheckCircle className="h-4 w-4" />,
  note_added: <MessageSquare className="h-4 w-4" />,
  message_sent: <Send className="h-4 w-4" />,
  message_received: <MailOpen className="h-4 w-4" />,
  approved: <UserCheck className="h-4 w-4 text-success" />,
  rejected: <UserX className="h-4 w-4 text-error" />,
  interview_invite_sent: <Mail className="h-4 w-4" />,
};

const actionLabels: Record<string, string> = {
  status_changed: "Status changed",
  note_added: "Note added",
  message_sent: "Message sent",
  message_received: "Reply received",
  approved: "Application approved",
  rejected: "Application rejected",
  interview_invite_sent: "Interview invite sent",
};

interface ActivityFeedProps {
  items: ActivityItem[];
}

export function ActivityFeed({ items }: ActivityFeedProps) {
  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-base-content text-lg">Activity</h2>
        </div>
        <div className="p-6">
          <p className="text-center text-base-content/60">No activity yet.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Activity</h2>
      </div>
      <div className="p-6">
        <div className="space-y-4">
          {items.map((item) => (
            <ActivityItemRow key={item.id} item={item} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ActivityItemRow({ item }: { item: ActivityItem }) {
  if (item.type === "message") {
    return (
      <div className="flex gap-3">
        <div className="mt-1 flex-shrink-0">
          <div className={`rounded-full p-2 ${item.direction === "inbound" ? "bg-info/20" : "bg-base-200"}`}>
            {item.direction === "inbound" ? (
              <MailOpen className="h-4 w-4 text-info" />
            ) : (
              <Send className="h-4 w-4 text-base-content/60" />
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-medium text-base-content">
              {item.direction === "inbound" ? "Reply received" : "Message sent"}
            </span>
            <span className="text-base-content/60 text-sm">
              {formatDistanceToNow(new Date(item.timestamp), { addSuffix: true })}
            </span>
          </div>
          <p className="text-base-content/60 text-sm">
            {item.direction === "inbound" ? `From: ${item.from_email}` : `By: ${item.actor_name}`}
          </p>
          <div className="mt-2 rounded-md bg-base-200 p-3">
            <p className="font-medium text-base-content text-sm">{item.subject}</p>
            <p className="mt-1 line-clamp-3 text-base-content/60 text-sm">{item.body}</p>
          </div>
        </div>
      </div>
    );
  }

  // Audit log item
  const icon = actionIcons[item.action || ""] || <CheckCircle className="h-4 w-4" />;
  const label = actionLabels[item.action || ""] || item.action;

  return (
    <div className="flex gap-3">
      <div className="mt-1 flex-shrink-0">
        <div className="rounded-full bg-base-200 p-2">{icon}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-medium text-base-content">{label}</span>
          <span className="text-base-content/60 text-sm">
            {formatDistanceToNow(new Date(item.timestamp), { addSuffix: true })}
          </span>
        </div>
        <p className="text-base-content/60 text-sm">By: {item.actor_name}</p>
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
          </div>
        )}
      </div>
    </div>
  );
}
