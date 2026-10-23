"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { AlertTriangle, Check, CheckCircle, Clock, MessageSquare, Send, User, X } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

type ConfirmationAction = "approve" | "waitlist" | "reject" | "complete-interview" | null;

export interface ApplicationActionsActions {
  sendInterviewInvite: (applicationId: string) => Promise<Result<void>>;
  approveApplication: (applicationId: string) => Promise<Result<void>>;
  rejectApplication: (applicationId: string, reason: string) => Promise<Result<void>>;
  waitlistApplication: (applicationId: string) => Promise<Result<void>>;
  addInterviewNote: (applicationId: string, note: string) => Promise<Result<void>>;
  assignInterviewer: (applicationId: string, interviewerId: string | null) => Promise<Result<void>>;
  markInterviewComplete: (applicationId: string) => Promise<Result<void>>;
  addRedFlag: (applicationId: string, flag: string) => Promise<Result<void>>;
  scheduleManualInterview: (applicationId: string, scheduledAt: string) => Promise<Result<void>>;
}

interface ApplicationActionsProps {
  application: {
    id: string;
    status: string | null;
    assigned_interviewer_id: string | null;
    interview_red_flags: { flag: string; logged_by: string; logged_at: string }[] | null;
    interview_scheduled_at: string | null;
  };
  admins: { id: string; name: string | null }[];
  actions: ApplicationActionsActions;
}

export function ApplicationActions({ application, admins, actions }: ApplicationActionsProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [redFlagText, setRedFlagText] = useState("");
  const [confirmationAction, setConfirmationAction] = useState<ConfirmationAction>(null);
  const [isRedFlagOpen, setIsRedFlagOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const closeConfirmation = useCallback(() => {
    setConfirmationAction(null);
    setRejectReason("");
    setActionError(null);
  }, []);

  // Manual interview scheduling — use local Date getters so admins see their own timezone
  const existingScheduledAt = application.interview_scheduled_at;
  const [scheduleDate, setScheduleDate] = useState<string>(() => {
    if (!existingScheduledAt) return "";
    const d = new Date(existingScheduledAt);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  });
  const [scheduleTime, setScheduleTime] = useState<string>(() => {
    if (!existingScheduledAt) return "";
    const d = new Date(existingScheduledAt);
    if (Number.isNaN(d.getTime())) return "";
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  });

  /** Wrap an async action with loading state, error handling, and router refresh. */
  async function withAction(fn: () => Promise<Result<void> | void>): Promise<boolean> {
    setIsLoading(true);
    setActionError(null);
    try {
      const result = await fn();
      if (result && !result.success) {
        setActionError(result.error ?? "Something went wrong. Please try again.");
        return false;
      }
      router.refresh();
      return true;
    } catch (err) {
      logError(err, { action: "applicationAction" });
      setActionError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      return false;
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSendInvite() {
    await withAction(() => actions.sendInterviewInvite(application.id));
  }

  async function handleApprove() {
    const didSucceed = await withAction(() => actions.approveApplication(application.id));
    if (didSucceed) closeConfirmation();
  }

  async function handleReject() {
    const trimmedReason = rejectReason.trim();
    if (!trimmedReason) return;
    const didSucceed = await withAction(() => actions.rejectApplication(application.id, trimmedReason));
    if (didSucceed) closeConfirmation();
  }

  async function handleWaitlist() {
    const didSucceed = await withAction(() => actions.waitlistApplication(application.id));
    if (didSucceed) closeConfirmation();
  }

  async function handleAddNote() {
    if (!noteText) return;
    await withAction(async () => {
      const result = await actions.addInterviewNote(application.id, noteText);
      if (result.success) {
        setNoteText("");
      }
      return result;
    });
  }

  async function handleAssignInterviewer(e: React.ChangeEvent<HTMLSelectElement>) {
    const interviewerId = e.target.value || null;
    await withAction(() => actions.assignInterviewer(application.id, interviewerId));
  }

  async function handleMarkComplete() {
    const didSucceed = await withAction(() => actions.markInterviewComplete(application.id));
    if (didSucceed) closeConfirmation();
  }

  async function handleAddRedFlag() {
    if (!redFlagText) return;
    await withAction(async () => {
      const result = await actions.addRedFlag(application.id, redFlagText);
      if (result.success) {
        setRedFlagText("");
        setIsRedFlagOpen(false);
      }
      return result;
    });
  }

  async function handleScheduleInterview() {
    if (!scheduleDate || !scheduleTime) return;
    const [y, mo, d] = scheduleDate.split("-").map(Number);
    const [h, mi] = scheduleTime.split(":").map(Number);
    const scheduledAt = new Date(y, mo - 1, d, h, mi, 0, 0).toISOString();
    await withAction(() => actions.scheduleManualInterview(application.id, scheduledAt));
  }

  const status = application.status ?? "pending";
  const redFlags = application.interview_red_flags || [];
  const confirmation = getConfirmationDetails(confirmationAction);

  useEffect(() => {
    if (!confirmationAction) {
      lastTriggerRef.current?.focus();
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [confirmationAction]);

  function openConfirmation(action: Exclude<ConfirmationAction, null>) {
    lastTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setActionError(null);
    setConfirmationAction(action);
  }

  async function handleConfirmAction() {
    if (confirmationAction === "approve") {
      await handleApprove();
      return;
    }
    if (confirmationAction === "waitlist") {
      await handleWaitlist();
      return;
    }
    if (confirmationAction === "reject") {
      await handleReject();
      return;
    }
    if (confirmationAction === "complete-interview") {
      await handleMarkComplete();
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-base-content text-lg">Actions</h2>
      </div>
      <div className="card-body space-y-4">
        {actionError && !confirmation && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{actionError}</span>
          </div>
        )}
        {/* Status-based actions. invite_sent is included so a stuck applicant
            (invite marked sent but never delivered) can be re-sent. */}
        {["pending", "invite_sent"].includes(status) && (
          <div className="space-y-1">
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={handleSendInvite}
              disabled={isLoading || !application.assigned_interviewer_id}
            >
              <Send className="mr-2 h-4 w-4" />
              {status === "invite_sent" ? "Resend Interview Invite" : "Send Interview Invite"}
            </button>
            {!application.assigned_interviewer_id && (
              <p className="text-center text-base-content/60 text-xs">Assign an interviewer first</p>
            )}
          </div>
        )}

        {/* Interviewer Assignment - available for pending and invite_sent */}
        {["pending", "invite_sent", "interview_scheduled"].includes(status) && (
          <div className="space-y-2">
            <label htmlFor="assign-interviewer" className="flex items-center gap-2 font-medium text-sm">
              <User className="h-4 w-4" />
              Assign Interviewer
            </label>
            <select
              id="assign-interviewer"
              className="select select-bordered w-full bg-base-200"
              value={application.assigned_interviewer_id || ""}
              onChange={handleAssignInterviewer}
              disabled={isLoading}
            >
              <option value="">Unassigned</option>
              {admins.map((admin) => (
                <option key={admin.id} value={admin.id}>
                  {admin.name || "Unknown Admin"}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Manual Interview Scheduling */}
        {["invite_sent", "interview_scheduled"].includes(status) && (
          <div className="space-y-2">
            <span className="flex items-center gap-2 font-medium text-sm">
              <Clock className="h-4 w-4" />
              Schedule Interview
            </span>
            <div className="flex gap-2">
              <input
                id="schedule-date"
                type="date"
                aria-label="Interview date"
                className="input input-bordered flex-1 bg-base-200"
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                disabled={isLoading}
              />
              <input
                id="schedule-time"
                type="time"
                aria-label="Interview time"
                className="input input-bordered w-28 bg-base-200"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                disabled={isLoading}
              />
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm w-full"
              onClick={handleScheduleInterview}
              disabled={isLoading || !scheduleDate || !scheduleTime}
            >
              {existingScheduledAt ? "Update Time" : "Set Interview Time"}
            </button>
          </div>
        )}

        {/* Mark Interview Complete */}
        {["invite_sent", "interview_scheduled"].includes(status) && (
          <button
            type="button"
            className="btn btn-outline btn-info w-full"
            onClick={() => openConfirmation("complete-interview")}
            disabled={isLoading}
          >
            <CheckCircle className="mr-2 h-4 w-4" />
            Mark Interview Complete
          </button>
        )}

        {/* Promote from waitlist */}
        {status === "waitlisted" && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Waitlisted</h3>
            <button
              type="button"
              className="btn btn-success w-full"
              onClick={() => openConfirmation("approve")}
              disabled={isLoading}
            >
              <Check className="mr-2 h-4 w-4" />
              Promote to Approved
            </button>
          </div>
        )}

        {/* Approval/Rejection actions - show for all actionable statuses */}
        {!["approved", "rejected", "waitlisted"].includes(status) && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Decision</h3>
            <div className="space-y-2">
              <button
                type="button"
                className="btn btn-success w-full"
                onClick={() => openConfirmation("approve")}
                disabled={isLoading}
              >
                <Check className="mr-2 h-4 w-4" />
                Approve Application
              </button>

              <button
                type="button"
                className="btn btn-outline btn-warning w-full"
                onClick={() => openConfirmation("waitlist")}
                disabled={isLoading}
              >
                <Clock className="mr-2 h-4 w-4" />
                Add to Waitlist
              </button>

              <button
                type="button"
                className="btn btn-outline btn-error w-full"
                onClick={() => openConfirmation("reject")}
                disabled={isLoading}
              >
                <X className="mr-2 h-4 w-4" />
                Reject Application
              </button>
            </div>
          </div>
        )}

        {/* Red Flags Section - show for all actionable statuses */}
        {!["approved", "rejected", "waitlisted"].includes(status) && (
          <div className="space-y-3 border-base-300 border-t pt-4">
            <h3 className="flex items-center gap-2 font-medium text-base-content">
              <AlertTriangle className="h-4 w-4 text-warning" />
              Red Flags
            </h3>

            {redFlags.length > 0 && (
              <div className="space-y-2">
                {redFlags.map((rf) => (
                  <div
                    key={`${rf.flag}-${rf.logged_at}`}
                    className="rounded border border-warning/20 bg-warning/10 p-2 text-sm text-warning-content"
                  >
                    ⚠️ {rf.flag}
                  </div>
                ))}
              </div>
            )}

            {!isRedFlagOpen ? (
              <button
                type="button"
                className="btn btn-outline btn-warning btn-sm w-full"
                onClick={() => setIsRedFlagOpen(true)}
                disabled={isLoading}
              >
                <AlertTriangle className="mr-2 h-4 w-4" />
                Log Red Flag
              </button>
            ) : (
              <div className="space-y-2">
                <textarea
                  className="textarea w-full border border-base-300 bg-base-100"
                  placeholder="Describe the concern..."
                  value={redFlagText}
                  onChange={(e) => setRedFlagText(e.target.value)}
                  rows={2}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-warning btn-sm flex-1"
                    onClick={handleAddRedFlag}
                    disabled={isLoading || !redFlagText}
                  >
                    Log Flag
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setIsRedFlagOpen(false);
                      setRedFlagText("");
                    }}
                    disabled={isLoading}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Add note - always available */}
        <div className="border-base-300 border-t pt-4">
          <h3 className="mb-2 font-medium text-base-content">
            <MessageSquare className="mr-2 inline h-4 w-4" />
            Add Note
          </h3>
          <textarea
            className="textarea w-full border border-base-300 bg-base-100"
            placeholder="Add a note about this applicant..."
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={3}
          />
          <button
            type="button"
            className="btn btn-outline mt-2 w-full"
            onClick={handleAddNote}
            disabled={isLoading || !noteText}
          >
            Add Note
          </button>
        </div>
      </div>

      {confirmation && (
        <dialog
          ref={dialogRef}
          aria-modal="true"
          aria-labelledby="application-action-confirm-title"
          className="modal"
          onCancel={(event) => {
            event.preventDefault();
            if (!isLoading) {
              closeConfirmation();
            }
          }}
        >
          <div className="modal-box relative max-w-md">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square absolute top-2 right-2"
              aria-label="Close confirmation modal"
              onClick={closeConfirmation}
              disabled={isLoading}
            >
              <X className="h-4 w-4" />
            </button>
            <h3 id="application-action-confirm-title" className="font-bold text-lg">
              {confirmation.title}
            </h3>
            <p className="mt-2 text-base-content/70 text-sm">{confirmation.description}</p>

            {actionError && (
              <div role="alert" className="alert alert-error mt-4 text-sm">
                <span>{actionError}</span>
              </div>
            )}

            {confirmationAction === "reject" && (
              <div className="mt-4 space-y-2">
                <label htmlFor="reject-reason" className="font-medium text-sm">
                  Internal rejection reason
                </label>
                <textarea
                  id="reject-reason"
                  className="textarea w-full border border-base-300 bg-base-100"
                  placeholder="Reason for rejection..."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  rows={4}
                  disabled={isLoading}
                />
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={closeConfirmation} disabled={isLoading}>
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${confirmation.buttonClass}`}
                onClick={handleConfirmAction}
                disabled={isLoading || (confirmationAction === "reject" && !rejectReason.trim())}
              >
                {isLoading ? "Working..." : confirmation.confirmLabel}
              </button>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Close confirmation modal"
              onClick={closeConfirmation}
              disabled={isLoading}
            />
          </form>
        </dialog>
      )}
    </div>
  );
}

function getConfirmationDetails(action: ConfirmationAction) {
  switch (action) {
    case "approve":
      return {
        title: "Approve application?",
        description: "This will approve the applicant and send the approved status update.",
        confirmLabel: "Approve",
        buttonClass: "btn-success",
      };
    case "waitlist":
      return {
        title: "Add to waitlist?",
        description: "This will move the applicant to the waitlist and send the waitlist status update.",
        confirmLabel: "Waitlist",
        buttonClass: "btn-warning",
      };
    case "reject":
      return {
        title: "Reject application?",
        description: "This will reject the applicant and send the rejected status update.",
        confirmLabel: "Reject",
        buttonClass: "btn-error",
      };
    case "complete-interview":
      return {
        title: "Mark interview complete?",
        description: "This will mark the interview as completed so the application is ready for a decision.",
        confirmLabel: "Mark Complete",
        buttonClass: "btn-info",
      };
    default:
      return null;
  }
}
