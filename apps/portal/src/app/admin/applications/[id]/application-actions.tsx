"use client";

import { useRef, useState } from "react";

import { useToast } from "@playa-os/portal-ui/ui/toast";
import {
  Button,
  InterviewScheduler,
  type InterviewSchedulerExistingBooking,
  type InterviewSchedulerInterviewer,
} from "@playaos/ui-kit";
import { AlertTriangle, CalendarClock, Check, CheckCircle, Clock, MessageSquare, Send, User, X } from "lucide-react";

import {
  addApplicantToEventWaitlist,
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

type DecisionType = "approve" | "waitlist" | "promote";

interface DecisionConfig {
  title: string;
  body: string;
  confirmLabel: string;
  variant: "success" | "warning";
  successMsg: string;
  errorMsg: string;
  action: () => Promise<ActionOutcome>;
}

type ActionOutcome = { success?: true } | { error?: string; code?: string };

interface ApplicationActionsProps {
  application: {
    id: string;
    status: string | null;
    /** The application's event; null for an annual application, which has no event waitlist. */
    event_id: string | null;
    assigned_interviewer_id: string | null;
    interview_red_flags: { flag: string; logged_by: string; logged_at: string }[] | null;
  };
  admins: { id: string; name: string | null }[];
  hasActiveInterviewers: boolean;
  /**
   * Active interviewer roster, scoped to current org. Required for manual
   * scheduling (PLA-224). `userId` (profiles.id) is used to map
   * `application.assigned_interviewer_id` — always a profiles.id (PLA-479) —
   * back to the matching interviewer's `id` for the scheduler's default
   * selection; it isn't passed to `InterviewScheduler` itself.
   */
  interviewers?: (InterviewSchedulerInterviewer & { userId: string })[];
  /** Currently confirmed booking, if any. Surfaces as a reschedule banner (PLA-224). */
  existingBooking?: InterviewSchedulerExistingBooking | null;
  /** The application's event is archived: no actions are offered (playa-0i3qp.11.2.63). */
  readOnly?: boolean;
}

export function ApplicationActions({
  application,
  admins,
  hasActiveInterviewers,
  interviewers = [],
  existingBooking = null,
  readOnly = false,
}: ApplicationActionsProps) {
  const { toast } = useToast();
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [redFlagText, setRedFlagText] = useState("");
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isRedFlagOpen, setIsRedFlagOpen] = useState(false);
  const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<DecisionType | null>(null);
  // The EVENT_FULL refusal's message (EventFullError.MESSAGE): the panel then offers the event waitlist.
  const [eventFullMessage, setEventFullMessage] = useState<string | null>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);

  const canSendInvite = hasActiveInterviewers || Boolean(application.assigned_interviewer_id);

  /** Resolves true when the action went through; a refused or failed one leaves its input in place. */
  async function run(action: () => Promise<ActionOutcome>, successMsg: string, fallbackError: string) {
    setIsLoading(true);
    try {
      const result = await action();
      if ("error" in result) {
        toast(result.error ?? fallbackError, "error");
        if ("code" in result && result.code === "event_full") setEventFullMessage(result.error ?? fallbackError);
        return false;
      }
      // A decision that went through retires the EVENT_FULL offer (#2369 review).
      setEventFullMessage(null);
      toast(successMsg, "success");
      return true;
    } catch {
      toast(fallbackError, "error");
      return false;
    } finally {
      setIsLoading(false);
    }
  }

  // Confirmation copy + handler per irreversible, applicant-notifying decision (PLA-519).
  // Reject keeps its own reason-capture flow below and is not routed through here.
  const decisions: Record<DecisionType, DecisionConfig> = {
    approve: {
      title: "Approve this application?",
      body: "The applicant will be approved and notified by email. This cannot be undone.",
      confirmLabel: "Approve Application",
      variant: "success",
      successMsg: "Application approved",
      errorMsg: "Failed to approve application",
      action: () => approveApplication(application.id),
    },
    waitlist: {
      title: "Add this application to the waitlist?",
      body: "The applicant will be moved to the waitlist and notified by email.",
      confirmLabel: "Add to Waitlist",
      variant: "warning",
      successMsg: "Application added to waitlist",
      errorMsg: "Failed to waitlist application",
      action: () => waitlistApplication(application.id),
    },
    promote: {
      title: "Promote to approved?",
      body: "This waitlisted applicant will be approved and notified by email. This cannot be undone.",
      confirmLabel: "Promote to Approved",
      variant: "success",
      successMsg: "Application approved",
      errorMsg: "Failed to approve application",
      action: () => approveApplication(application.id),
    },
  };

  function openDecision(type: DecisionType) {
    setPendingDecision(type);
    confirmDialogRef.current?.showModal();
  }

  function confirmDecision() {
    if (!pendingDecision) return;
    const decision = decisions[pendingDecision];
    confirmDialogRef.current?.close();
    setPendingDecision(null);
    run(decision.action, decision.successMsg, decision.errorMsg);
  }

  const status = application.status ?? "pending";
  const redFlags = application.interview_red_flags || [];

  if (readOnly) {
    return (
      <div className="rounded-lg bg-base-100 shadow">
        <div className="border-base-300 border-b p-6">
          <h2 className="font-semibold text-base-content text-lg">Actions</h2>
        </div>
        <div className="space-y-4 p-6">
          <p className="text-base-content/70 text-sm">This event is archived, so this application is read-only.</p>
          {redFlags.length > 0 && (
            <div className="space-y-3 border-base-300 border-t pt-4">
              <RedFlagsHeading />
              <RedFlagList redFlags={redFlags} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg bg-base-100 shadow">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Actions</h2>
      </div>
      <div className="space-y-4 p-6">
        {eventFullMessage && application.event_id && status !== "approved" && status !== "rejected" && (
          <div role="alert" className="alert alert-warning flex flex-col items-start gap-2">
            <p className="text-sm">{eventFullMessage}</p>
            <Button
              variant="warning"
              loading={isLoading}
              disabled={isLoading}
              onClick={() =>
                run(
                  async () => {
                    const result = await addApplicantToEventWaitlist(application.id);
                    if (!result.success) return { error: result.error };
                    setEventFullMessage(null);
                    return { success: true };
                  },
                  "Added to the event waitlist",
                  "Failed to add to the event waitlist",
                )
              }
            >
              <Clock className="mr-2 h-4 w-4" />
              Add to event waitlist
            </Button>
          </div>
        )}
        {status === "pending" && (
          <div className="space-y-2">
            {!canSendInvite && (
              <p className="flex items-center gap-1 text-sm text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                No active interviewers — add one in Settings before sending invites.
              </p>
            )}
            <Button
              variant="primary"
              className="w-full"
              loading={isLoading}
              disabled={!canSendInvite || isLoading}
              onClick={() =>
                run(() => sendInterviewInvite(application.id), "Invite sent successfully", "Failed to send invite")
              }
            >
              <Send className="mr-2 h-4 w-4" />
              Send Vibe Check Invite
            </Button>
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
              <Button
                variant="secondary"
                className="w-full"
                loading={isLoading}
                onClick={() => setIsSchedulerOpen(true)}
              >
                <CalendarClock className="mr-2 h-4 w-4" />
                {existingBooking ? "Reschedule Manually" : "Schedule Manually"}
              </Button>
            ) : (
              <InterviewScheduler
                disabled={isLoading}
                interviewers={interviewers}
                defaultInterviewerId={
                  interviewers.find((i) => i.userId === application.assigned_interviewer_id)?.id ?? null
                }
                existingBooking={existingBooking}
                onSchedule={async (input) => {
                  setIsLoading(true);
                  try {
                    const result = await scheduleInterviewManually(application.id, input);
                    if ("error" in result) {
                      toast(result.error, "error");
                      return { success: false, error: result.error };
                    }
                    toast("Vibe check scheduled", "success");
                    setIsSchedulerOpen(false);
                    return { success: true };
                  } finally {
                    setIsLoading(false);
                  }
                }}
                onCancel={() => setIsSchedulerOpen(false)}
              />
            )}
          </div>
        )}

        {["invite_sent", "interview_scheduled"].includes(status) && (
          <Button
            variant="info"
            className="w-full"
            loading={isLoading}
            onClick={() =>
              run(
                () => markInterviewComplete(application.id),
                "Vibe check marked complete",
                "Failed to mark vibe check complete",
              )
            }
          >
            <CheckCircle className="mr-2 h-4 w-4" />
            Mark Vibe Check Complete
          </Button>
        )}

        {status === "waitlisted" && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Waitlisted</h3>
            <Button variant="success" className="w-full" loading={isLoading} onClick={() => openDecision("promote")}>
              <Check className="mr-2 h-4 w-4" />
              Promote to Approved
            </Button>
          </div>
        )}

        {!["approved", "rejected", "waitlisted"].includes(status) && (
          <div className="border-base-300 border-t pt-4">
            <h3 className="mb-3 font-medium text-base-content">Decision</h3>
            <div className="space-y-2">
              <Button variant="success" className="w-full" loading={isLoading} onClick={() => openDecision("approve")}>
                <Check className="mr-2 h-4 w-4" />
                Approve Application
              </Button>

              <Button variant="warning" className="w-full" loading={isLoading} onClick={() => openDecision("waitlist")}>
                <Clock className="mr-2 h-4 w-4" />
                Add to Waitlist
              </Button>

              {!isRejectOpen ? (
                <Button variant="error" className="w-full" loading={isLoading} onClick={() => setIsRejectOpen(true)}>
                  <X className="mr-2 h-4 w-4" />
                  Reject Application
                </Button>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="reject-reason" className="sr-only">
                    Reason for rejection
                  </label>
                  <textarea
                    id="reject-reason"
                    className="textarea textarea-bordered w-full bg-base-200"
                    placeholder="Reason for rejection..."
                    disabled={isLoading}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    rows={3}
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="error"
                      className="flex-1"
                      loading={isLoading}
                      disabled={!rejectReason || isLoading}
                      onClick={async () => {
                        if (!rejectReason) return;
                        const saved = await run(
                          () => rejectApplication(application.id, rejectReason),
                          "Application rejected",
                          "Failed to reject application",
                        );
                        if (!saved) return;
                        setIsRejectOpen(false);
                        setRejectReason("");
                      }}
                    >
                      Confirm Reject
                    </Button>
                    <Button
                      variant="ghost"
                      loading={isLoading}
                      onClick={() => {
                        setIsRejectOpen(false);
                        setRejectReason("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!["approved", "rejected", "waitlisted"].includes(status) && (
          <div className="space-y-3 border-base-300 border-t pt-4">
            <RedFlagsHeading />
            {redFlags.length > 0 && <RedFlagList redFlags={redFlags} />}

            {!isRedFlagOpen ? (
              <Button
                variant="warning"
                size="sm"
                className="w-full"
                loading={isLoading}
                onClick={() => setIsRedFlagOpen(true)}
              >
                <AlertTriangle className="mr-2 h-4 w-4" />
                Log Red Flag
              </Button>
            ) : (
              <div className="space-y-2">
                <textarea
                  className="textarea textarea-bordered w-full bg-base-200"
                  placeholder="Describe the concern..."
                  disabled={isLoading}
                  value={redFlagText}
                  onChange={(e) => setRedFlagText(e.target.value)}
                  rows={2}
                />
                <div className="flex gap-2">
                  <Button
                    variant="warning"
                    size="sm"
                    className="flex-1"
                    loading={isLoading}
                    disabled={!redFlagText || isLoading}
                    onClick={async () => {
                      if (!redFlagText) return;
                      const saved = await run(
                        () => addRedFlag(application.id, redFlagText),
                        "Red flag logged",
                        "Failed to log red flag",
                      );
                      if (!saved) return;
                      setRedFlagText("");
                      setIsRedFlagOpen(false);
                    }}
                  >
                    Log Flag
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={isLoading}
                    onClick={() => {
                      setIsRedFlagOpen(false);
                      setRedFlagText("");
                    }}
                  >
                    Cancel
                  </Button>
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
            disabled={isLoading}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={3}
          />
          <Button
            variant="outline"
            className="mt-2 w-full"
            loading={isLoading}
            disabled={!noteText || isLoading}
            onClick={async () => {
              if (!noteText) return;
              const saved = await run(
                () => addInterviewNote(application.id, noteText),
                "Note added",
                "Failed to add note",
              );
              if (saved) setNoteText("");
            }}
          >
            Add Note
          </Button>
        </div>
      </div>

      <dialog
        ref={confirmDialogRef}
        className="modal"
        onCancel={(event) => {
          if (isLoading) event.preventDefault();
        }}
      >
        {pendingDecision && (
          <div className="modal-box">
            <h3 className="font-bold text-lg">{decisions[pendingDecision].title}</h3>
            <p className="py-4 text-base-content/70 text-sm">{decisions[pendingDecision].body}</p>
            <div className="modal-action">
              <form method="dialog">
                <Button variant="ghost" type="submit" disabled={isLoading} onClick={() => setPendingDecision(null)}>
                  Cancel
                </Button>
              </form>
              <Button variant={decisions[pendingDecision].variant} loading={isLoading} onClick={confirmDecision}>
                {decisions[pendingDecision].confirmLabel}
              </Button>
            </div>
          </div>
        )}
        <form method="dialog" className="modal-backdrop">
          <button type="submit" onClick={() => setPendingDecision(null)}>
            close
          </button>
        </form>
      </dialog>
    </div>
  );
}

function RedFlagsHeading() {
  return (
    <h3 className="flex items-center gap-2 font-medium text-base-content">
      <AlertTriangle className="h-4 w-4 text-warning" />
      Red Flags
    </h3>
  );
}

/** Saved red flags, shown on a writable and a read-only application alike (#2456 review). */
function RedFlagList({ redFlags }: { redFlags: { flag: string; logged_at: string }[] }) {
  return (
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
  );
}
