"use client";

import { useState } from "react";

import Link from "next/link";

import { formatDistanceToNow } from "date-fns";
import { Eye, Flame, GripVertical, Send, Users } from "lucide-react";

import { sendInterviewInvite } from "./actions";

interface Application {
  id: string;
  status: string;
  burning_man_before: boolean | null;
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
  pending: { label: "Pending Review", color: "text-warning", bgColor: "bg-warning/10" },
  invite_sent: { label: "Invite Sent", color: "text-info", bgColor: "bg-info/10" },
  interview_scheduled: { label: "Scheduled", color: "text-primary", bgColor: "bg-primary/10" },
  interviewed: { label: "Interviewed", color: "text-secondary", bgColor: "bg-secondary/10" },
  approved: { label: "Approved", color: "text-success", bgColor: "bg-success/10" },
  waitlisted: { label: "Waitlisted", color: "text-neutral", bgColor: "bg-neutral/10" },
  rejected: { label: "Rejected", color: "text-error", bgColor: "bg-error/10" },
};

// Define the status columns to show in kanban (active pipeline only)
const kanbanStatuses = ["pending", "invite_sent", "interview_scheduled", "interviewed"];

interface ApplicationKanbanProps {
  applications: Application[];
}

export function ApplicationKanban({ applications }: ApplicationKanbanProps) {
  const [loadingId, setLoadingId] = useState<string | null>(null);

  async function handleQuickInvite(id: string) {
    setLoadingId(id);
    await sendInterviewInvite(id);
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
                            <span title="Virgin Burner">
                              <Flame className="h-3.5 w-3.5 text-warning" />
                            </span>
                          )}
                          {app.referred_by && (
                            <span title={`Referred by ${app.referred_by.name}`}>
                              <Users className="h-3.5 w-3.5 text-success" />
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
                              disabled={loadingId === app.id}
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
