"use client";

import { useState } from "react";

import { AlertTriangle, Check, CheckCircle, Clock, MessageSquare, Send, User, X } from "lucide-react";

import {
  addInterviewNote,
  addRedFlag,
  approveApplication,
  assignInterviewer,
  markInterviewComplete,
  rejectApplication,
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
}

export function ApplicationActions({ application, admins }: ApplicationActionsProps) {
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [redFlagText, setRedFlagText] = useState("");
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [isRedFlagOpen, setIsRedFlagOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSendInvite() {
    setIsLoading(true);
    await sendInterviewInvite(application.id);
    setIsLoading(false);
  }

  async function handleApprove() {
    setIsLoading(true);
    await approveApplication(application.id);
    setIsLoading(false);
  }

  async function handleReject() {
    if (!rejectReason) return;
    setIsLoading(true);
    await rejectApplication(application.id, rejectReason);
    setIsRejectOpen(false);
    setRejectReason("");
    setIsLoading(false);
  }

  async function handleWaitlist() {
    setIsLoading(true);
    await waitlistApplication(application.id);
    setIsLoading(false);
  }

  async function handleAddNote() {
    if (!noteText) return;
    setIsLoading(true);
    await addInterviewNote(application.id, noteText);
    setNoteText("");
    setIsLoading(false);
  }

  async function handleAssignInterviewer(e: React.ChangeEvent<HTMLSelectElement>) {
    const interviewerId = e.target.value || null;
    setIsLoading(true);
    await assignInterviewer(application.id, interviewerId);
    setIsLoading(false);
  }

  async function handleMarkComplete() {
    setIsLoading(true);
    await markInterviewComplete(application.id);
    setIsLoading(false);
  }

  async function handleAddRedFlag() {
    if (!redFlagText) return;
    setIsLoading(true);
    await addRedFlag(application.id, redFlagText);
    setRedFlagText("");
    setIsRedFlagOpen(false);
    setIsLoading(false);
  }

  const status = application.status ?? "pending";
  const redFlags = application.interview_red_flags || [];

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
      <div className="border-base-300 border-b p-6">
        <h2 className="font-semibold text-base-content text-lg">Actions</h2>
      </div>
      <div className="space-y-4 p-6">
        {/* Status-based actions */}
        {status === "pending" && (
          <button type="button" className="btn btn-primary w-full" onClick={handleSendInvite} disabled={isLoading}>
            <Send className="mr-2 h-4 w-4" />
            Send Interview Invite
          </button>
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
              className="select select-bordered w-full"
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

        {/* Mark Interview Complete */}
        {["invite_sent", "interview_scheduled"].includes(status) && (
          <button
            type="button"
            className="btn btn-outline btn-info w-full"
            onClick={handleMarkComplete}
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
            <button type="button" className="btn btn-success w-full" onClick={handleApprove} disabled={isLoading}>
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
              <button type="button" className="btn btn-success w-full" onClick={handleApprove} disabled={isLoading}>
                <Check className="mr-2 h-4 w-4" />
                Approve Application
              </button>

              <button
                type="button"
                className="btn btn-outline btn-warning w-full"
                onClick={handleWaitlist}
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
                  <textarea
                    className="textarea w-full border border-base-300 bg-base-100"
                    placeholder="Reason for rejection..."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    rows={3}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-error flex-1"
                      onClick={handleReject}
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
    </div>
  );
}
