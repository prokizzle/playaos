"use client";

import { useState } from "react";

import {
  InterviewScheduler,
  type InterviewSchedulerExistingBooking,
  type InterviewSchedulerInterviewer,
} from "@playaos/ui-kit";
import { AlertTriangle, CalendarClock, Check, CheckCircle, Clock, MessageSquare, Send, User, X } from "lucide-react";

import { useToast } from "../../../../components/ui/toast";
import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  markInterviewComplete,
  rejectApplication,
  scheduleInterviewManually,
  sendInterviewInvite,
  waitlistApplication,
} from "../actions";

interface ApplicationActionsProps {
  application: {
    id: string;
    status: string | null;
    assigned_interviewer_id: string | null;
    interview_red_flags: { flag: string; logged_by: string; logged_at: string }[] | null;
  };
  admins: { id: string; name: string | null }[];
  hasActiveInterviewers: boolean;
  /** Active interviewer roster, scoped to current org. Required for manual scheduling (PLA-224). */
  interviewers?: InterviewSchedulerInterviewer[];
  /** Currently confirmed booking, if any. Surfaces as a reschedule banner (PLA-224). */
  existingBooking?: InterviewSchedulerExistingBooking | null;
}

export function ApplicationActions({
  application,
  admins,
  hasActiveInterviewers,
  interviewers = [],
  existingBooking = null,
}: ApplicationActionsProps) {
  const { toast } = useToast();
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [redFlagText, setRedFlagText] = useState("");
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isRedFlagOpen, setIsRedFlagOpen] = useState(false);
  const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const canSendInvite = hasActiveInterviewers || Boolean(application.assigned_interviewer_id);

  async function run(
    action: () => Promise<{ success?: true } | { error?: string }>,
    successMsg: string,
    fallbackError: string,
  ) {
    setIsLoading(true);
    try {
      const result = await action();
      if ("error" in result) {
        toast(result.error ?? fallbackError, "error");
      } else {
        toast(successMsg, "success");
      }
    } catch {
      toast(fallbackError, "error");
    } finally {
      setIsLoading(false);
    }
  }

  const status = application.status ?? "pending";
  const redFlags = application.interview_red_flags || [];

  return (
    <div className="rounded-lg bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Actions</h2>
      </div>
      <div className="space-y-4 p-6">
        {status === "pending" && (
          <div className="space-y-2">
            {!canSendInvite && (
              <p className="flex items-center gap-1 text-sm text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                No active interviewers — add one in Settings before sending invites.
              </p>
            )}
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() =>
                run(() => sendInterviewInvite(application.id), "Invite sent successfully", "Failed to send invite")
              }
              disabled={isLoading || !canSendInvite}
            >
              <Send className="mr-2 h-4 w-4" />
              Send Interview Invite
            </button>
          </div>
        )}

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
              onChange={(e) => {
                const interviewerId = e.target.value || null;
                run(
                  () => assignInterviewer(application.id, interviewerId),
                  interviewerId ? "Interviewer assigned" : "Interviewer unassigned",
                  "Failed to assign interviewer",
                );
              }}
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

        {["invite_sent", "interview_scheduled"].includes(status) && interviewers.length > 0 && (
          <div className="space-y-2">
            {!isSchedulerOpen ? (
              <button
                type="button"
                className="btn btn-outline btn-secondary w-full"
                onClick={() => setIsSchedulerOpen(true)}
                disabled={isLoading}
              >
                <CalendarClock className="mr-2 h-4 w-4" />
                {existingBooking ? "Reschedule Manually" : "Schedule Manually"}
              </button>
            ) : (
              <InterviewScheduler
                interviewers={interviewers}
                defaultInterviewerId={application.assigned_interviewer_id}
                existingBooking={existingBooking}
                onSchedule={async (input) => {
                  const result = await scheduleInterviewManually(application.id, input);
                  if ("error" in result) {
                    toast(result.error, "error");
                    return { success: false, error: result.error };
                  }
                  toast("Interview scheduled", "success");
                  setIsSchedulerOpen(false);
                  return { success: true };
                }}
                onCancel={() => setIsSchedulerOpen(false)}
              />
            )}
          </div>
        )}

        {["invite_sent", "interview_scheduled"].includes(status) && (
          <button
            type="button"
            className="btn btn-outline btn-info w-full"
            onClick={() =>
              run(
                () => markInterviewComplete(application.id),
                "Interview marked complete",
                "Failed to mark interview complete",
              )
            }
            disabled={isLoading}
          >
            <CheckCircle className="mr-2 h-4 w-4" />
            Mark Interview Complete
          </button>
        )}

        {status === "waitlisted" && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Waitlisted</h3>
            <button
              type="button"
              className="btn btn-success w-full"
              onClick={() =>
                run(() => approveApplication(application.id), "Application approved", "Failed to approve application")
              }
              disabled={isLoading}
            >
              <Check className="mr-2 h-4 w-4" />
              Promote to Approved
            </button>
          </div>
        )}

        {!["approved", "rejected", "waitlisted"].includes(status) && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Decision</h3>
            <div className="space-y-2">
              <button
                type="button"
                className="btn btn-success w-full"
                onClick={() =>
                  run(() => approveApplication(application.id), "Application approved", "Failed to approve application")
                }
                disabled={isLoading}
              >
                <Check className="mr-2 h-4 w-4" />
                Approve Application
              </button>

              <button
                type="button"
                className="btn btn-outline btn-warning w-full"
                onClick={() =>
                  run(
                    () => waitlistApplication(application.id),
                    "Application added to waitlist",
                    "Failed to waitlist application",
                  )
                }
                disabled={isLoading}
              >
                <Clock className="mr-2 h-4 w-4" />
                Add to Waitlist
              </button>

              {!isRejectOpen ? (
                <button
                  type="button"
                  className="btn btn-outline btn-error w-full"
                  onClick={() => setIsRejectOpen(true)}
                  disabled={isLoading}
                >
                  <X className="mr-2 h-4 w-4" />
                  Reject Application
                </button>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="reject-reason" className="sr-only">
                    Reason for rejection
                  </label>
                  <textarea
                    id="reject-reason"
                    className="textarea textarea-bordered w-full bg-base-200"
                    placeholder="Reason for rejection..."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    rows={3}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-error flex-1"
                      onClick={() => {
                        if (!rejectReason) return;
                        const reason = rejectReason;
                        setIsRejectOpen(false);
                        setRejectReason("");
                        run(
                          () => rejectApplication(application.id, reason),
                          "Application rejected",
                          "Failed to reject application",
                        );
                      }}
                      disabled={isLoading || !rejectReason}
                    >
                      Confirm Reject
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setIsRejectOpen(false);
                        setRejectReason("");
                      }}
                      disabled={isLoading}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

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
                    <AlertTriangle className="inline h-4 w-4 shrink-0" /> {rf.flag}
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
                  className="textarea textarea-bordered w-full bg-base-200"
                  placeholder="Describe the concern..."
                  value={redFlagText}
                  onChange={(e) => setRedFlagText(e.target.value)}
                  rows={2}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-warning btn-sm flex-1"
                    onClick={() => {
                      if (!redFlagText) return;
                      const flag = redFlagText;
                      setRedFlagText("");
                      setIsRedFlagOpen(false);
                      run(() => addRedFlag(application.id, flag), "Red flag logged", "Failed to log red flag");
                    }}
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

        <div className="border-base-300 border-t pt-4">
          <h3 className="mb-2 font-medium text-base-content">
            <MessageSquare className="mr-2 inline h-4 w-4" />
            Add Note
          </h3>
          <textarea
            className="textarea textarea-bordered w-full bg-base-200"
            placeholder="Add a note about this applicant..."
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={3}
          />
          <button
            type="button"
            className="btn btn-outline mt-2 w-full"
            onClick={() => {
              if (!noteText) return;
              const note = noteText;
              setNoteText("");
              run(() => addInterviewNote(application.id, note), "Note added", "Failed to add note");
            }}
            disabled={isLoading || !noteText}
          >
            Add Note
          </button>
        </div>
      </div>
    </div>
  );
}
