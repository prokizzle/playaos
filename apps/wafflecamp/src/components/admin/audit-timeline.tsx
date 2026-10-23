"use client";

import { formatDistanceToNow } from "date-fns";
import { AlertCircle, CheckCircle, Clock, Mail, Webhook, XCircle } from "lucide-react";

interface EmailLogEntry {
  id: string;
  email_type: string;
  subject: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  user?: { name: string } | null;
}

interface WebhookLogEntry {
  id: string;
  provider: string;
  event_type: string;
  processing_status: string | null;
  error_message: string | null;
  created_at: string | null;
}

type AuditEvent =
  | { type: "email"; data: EmailLogEntry; timestamp: string }
  | { type: "webhook"; data: WebhookLogEntry; timestamp: string };

interface AuditTimelineProps {
  emailLogs: EmailLogEntry[];
  webhookLogs: WebhookLogEntry[];
  limit?: number;
}

function getStatusIcon(status: string) {
  switch (status) {
    case "processed":
      return <CheckCircle className="h-4 w-4 text-success" />;
    case "failed":
      return <XCircle className="h-4 w-4 text-error" />;
    case "pending":
      return <Clock className="h-4 w-4 text-warning" />;
    default:
      return <AlertCircle className="h-4 w-4 text-base-content/50" />;
  }
}

function getStatusBadge(status: string) {
  switch (status) {
    case "processed":
      return "badge-success";
    case "failed":
      return "badge-error";
    case "pending":
      return "badge-warning";
    default:
      return "badge-ghost";
  }
}

export function AuditTimeline({ emailLogs, webhookLogs, limit = 50 }: AuditTimelineProps) {
  // Combine and sort events by timestamp
  const events: AuditEvent[] = [
    ...emailLogs
      .filter((log): log is EmailLogEntry & { sent_at: string } => log.sent_at !== null)
      .map((log) => ({
        type: "email" as const,
        data: log,
        timestamp: log.sent_at,
      })),
    ...webhookLogs
      .filter((log): log is WebhookLogEntry & { created_at: string } => log.created_at !== null)
      .map((log) => ({
        type: "webhook" as const,
        data: log,
        timestamp: log.created_at,
      })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);

  if (events.length === 0) {
    return <div className="py-8 text-center text-base-content/60">No audit events recorded yet.</div>;
  }

  return (
    <ul className="timeline timeline-vertical">
      {events.map((event, index) => (
        <li key={`${event.type}-${event.type === "email" ? event.data.id : event.data.id}`}>
          {index > 0 && <hr />}

          <div className="timeline-start text-base-content/60 text-sm">
            {formatDistanceToNow(new Date(event.timestamp), { addSuffix: true })}
          </div>

          <div className="timeline-middle">
            {event.type === "email" ? (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/20">
                <Mail className="h-4 w-4 text-primary" />
              </div>
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary/20">
                <Webhook className="h-4 w-4 text-secondary" />
              </div>
            )}
          </div>

          <div className="timeline-end timeline-box">
            {event.type === "email" ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="badge badge-sm badge-primary">{event.data.email_type}</span>
                  {event.data.opened_at && <span className="badge badge-sm badge-success">Opened</span>}
                  {event.data.clicked_at && <span className="badge badge-sm badge-info">Clicked</span>}
                </div>
                <p className="font-medium text-sm">{event.data.subject}</p>
                {event.data.user?.name && <p className="text-base-content/60 text-xs">To: {event.data.user.name}</p>}
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="badge badge-sm badge-secondary capitalize">{event.data.provider}</span>
                  <span className={`badge badge-sm ${getStatusBadge(event.data.processing_status ?? "pending")}`}>
                    {getStatusIcon(event.data.processing_status ?? "pending")}
                    <span className="ml-1">{event.data.processing_status ?? "pending"}</span>
                  </span>
                </div>
                <p className="font-medium text-sm">{event.data.event_type}</p>
                {event.data.error_message && <p className="text-error text-xs">{event.data.error_message}</p>}
              </div>
            )}
          </div>

          {index < events.length - 1 && <hr />}
        </li>
      ))}
    </ul>
  );
}
