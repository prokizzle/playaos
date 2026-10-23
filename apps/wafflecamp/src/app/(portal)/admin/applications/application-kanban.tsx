"use client";

import { useState } from "react";

import Link from "next/link";

import { formatDistanceToNow } from "date-fns";
import { Eye, GripVertical, Send } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface ApplicationKanbanActions {
  sendInterviewInvite: (applicationId: string) => Promise<Result<void>>;
}

interface Application {
  id: string;
  status: string;
  burning_man_before: boolean | null;
  assigned_interviewer_id: string | null;
  created_at: string;
  profile: {
    id: string;
    name: string | null;
    email: string;
  };
  referred_by?: {
    id: string;
    name: string | null;
  } | null;
}

const statusConfig: Record<string, { label: string; color: string; bgColor: string }> = {
  draft: { label: "Application Started", color: "text-slate-700", bgColor: "bg-slate-50" },
  pending: { label: "Application Submitted", color: "text-yellow-700", bgColor: "bg-yellow-50" },
  invite_sent: { label: "Invite Sent", color: "text-blue-700", bgColor: "bg-blue-50" },
  interview_scheduled: { label: "Scheduled", color: "text-purple-700", bgColor: "bg-purple-50" },
  interviewed: { label: "Interviewed", color: "text-indigo-700", bgColor: "bg-indigo-50" },
  approved: { label: "Approved", color: "text-green-700", bgColor: "bg-green-50" },
  waitlisted: { label: "Waitlisted", color: "text-orange-700", bgColor: "bg-orange-50" },
  rejected: { label: "Rejected", color: "text-red-700", bgColor: "bg-red-50" },
};

// Define the status columns to show in kanban (active pipeline only)
const kanbanStatuses = ["draft", "pending", "invite_sent", "interview_scheduled", "interviewed"];

interface ApplicationKanbanProps {
  applications: Application[];
  actions: ApplicationKanbanActions;
}

export function ApplicationKanban({ applications, actions }: ApplicationKanbanProps) {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; type: "success" | "error"; message: string } | null>(null);

  async function handleQuickInvite(id: string) {
    setLoadingId(id);
    setFeedback(null);
    const result = await actions.sendInterviewInvite(id);
    if (result && "error" in result) {
      setFeedback({ id, type: "error", message: result.error ?? "Something went wrong" });
    } else {
      setFeedback({ id, type: "success", message: "Interview invite sent" });
      setTimeout(() => setFeedback((f) => (f?.id === id ? null : f)), 3000);
    }
    setLoadingId(null);
  }

  // Group applications by status
  const grouped = kanbanStatuses.reduce(
    (acc, status) => {
      acc[status] = applications.filter((app) => app.status === status);
      return acc;
    },
    {} as Record<string, Application[]>,
  );

  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-max gap-4 pb-4">
        {kanbanStatuses.map((status) => {
          const config = statusConfig[status];
          const apps = grouped[status] || [];

          return (
            <div key={status} className={`w-72 rounded-lg border border-base-300 ${config.bgColor} flex flex-col`}>
              {/* Column Header */}
              <div className="border-base-300/50 border-b p-3">
                <div className="flex items-center justify-between">
                  <h3 className={`font-semibold ${config.color}`}>{config.label}</h3>
                  <span className="badge badge-ghost badge-sm">{apps.length}</span>
                </div>
              </div>

              {/* Cards */}
              <div className="max-h-[60vh] flex-1 space-y-2 overflow-y-auto p-2">
                {apps.map((app) => (
                  <div
                    key={app.id}
                    className="rounded-lg border border-base-300 bg-base-100 p-3 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start gap-2">
                      <GripVertical className="mt-0.5 h-4 w-4 flex-shrink-0 text-base-content/60/50" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/admin/applications/${app.id}`}
                            className="truncate font-medium text-base-content hover:text-primary"
                          >
                            {app.profile.name}
                          </Link>
                          {app.burning_man_before === false && (
                            <span className="text-xs" title="Virgin Burner">
                              🔥
                            </span>
                          )}
                          {app.referred_by && (
                            <span className="text-xs" title={`Referred by ${app.referred_by.name}`}>
                              👥
                            </span>
                          )}
                        </div>
                        <p className="truncate text-base-content/60 text-sm">{app.profile.email}</p>
                        <p className="mt-1 text-base-content/60 text-xs">
                          {formatDistanceToNow(new Date(app.created_at), { addSuffix: true })}
                        </p>

                        {/* Quick actions */}
                        <div className="mt-2 flex gap-1">
                          <Link href={`/admin/applications/${app.id}`} className="btn btn-ghost btn-xs">
                            <Eye className="h-3 w-3" />
                          </Link>
                          {status === "pending" && (
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => handleQuickInvite(app.id)}
                              disabled={loadingId === app.id || !app.assigned_interviewer_id}
                              title={!app.assigned_interviewer_id ? "Assign an interviewer first" : undefined}
                            >
                              {loadingId === app.id ? (
                                <span className="loading loading-spinner loading-xs" />
                              ) : (
                                <>
                                  <Send className="h-3 w-3" />
                                  <span className="ml-1">Invite</span>
                                </>
                              )}
                            </button>
                          )}
                          {feedback?.id === app.id && (
                            <span className={`text-xs ${feedback.type === "success" ? "text-success" : "text-error"}`}>
                              {feedback.message}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}

                {apps.length === 0 && (
                  <div className="py-8 text-center text-base-content/60 text-sm">No applications</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
