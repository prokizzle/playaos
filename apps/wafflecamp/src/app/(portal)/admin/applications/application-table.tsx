"use client";

import { useRef, useState } from "react";

import Link from "next/link";

import { formatDistanceToNow } from "date-fns";
import { Check, Eye, MessageSquare, MoreHorizontal, Send, X } from "lucide-react";

import type { Result } from "@/lib/errors/result";

import { applicationStatusColors as statusColors } from "./application-badges";

export interface ApplicationTableActions {
  sendInterviewInvite: (applicationId: string) => Promise<Result<void>>;
  approveApplication: (applicationId: string) => Promise<Result<void>>;
  rejectApplication: (applicationId: string, reason: string) => Promise<Result<void>>;
  addInterviewNote: (applicationId: string, note: string) => Promise<Result<void>>;
}

interface Application {
  id: string;
  status: string;
  why_join: string;
  burning_man_before: boolean | null;
  assigned_interviewer_id: string | null;
  interviewer_notes: unknown[];
  created_at: string;
  profile: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
    arrival_date: string | null;
    departure_date: string | null;
  };
  referred_by?: {
    id: string;
    name: string;
  } | null;
}

export function ApplicationTable({
  applications,
  actions,
}: {
  applications: Application[];
  actions: ApplicationTableActions;
}) {
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [feedback, setFeedback] = useState<{ id: string; type: "success" | "error"; message: string } | null>(null);
  const noteDialogRef = useRef<HTMLDialogElement>(null);
  const rejectDialogRef = useRef<HTMLDialogElement>(null);

  async function handleSendInvite(app: Application) {
    if (!app.assigned_interviewer_id) return;
    setFeedback(null);
    const result = await actions.sendInterviewInvite(app.id);
    if (!result.success) {
      setFeedback({ id: app.id, type: "error", message: result.error ?? "Something went wrong" });
    } else {
      setFeedback({ id: app.id, type: "success", message: "Invite sent!" });
      setTimeout(() => setFeedback((f) => (f?.id === app.id ? null : f)), 3000);
    }
  }

  async function handleApprove(id: string) {
    const result = await actions.approveApplication(id);
    if (!result.success) {
      setFeedback({ id, type: "error", message: result.error ?? "Failed to approve application" });
    }
  }

  async function handleReject() {
    if (!selectedApp || !rejectReason) return;
    const result = await actions.rejectApplication(selectedApp.id, rejectReason);
    if (result.success) {
      rejectDialogRef.current?.close();
      setRejectReason("");
    } else {
      setFeedback({ id: selectedApp.id, type: "error", message: result.error ?? "Failed to reject application" });
    }
  }

  async function handleAddNote() {
    if (!selectedApp || !noteText) return;
    const result = await actions.addInterviewNote(selectedApp.id, noteText);
    if (result.success) {
      noteDialogRef.current?.close();
      setNoteText("");
    } else {
      setFeedback({ id: selectedApp.id, type: "error", message: result.error ?? "Failed to save note" });
    }
  }

  return (
    <>
      <div className="overflow-x-auto pb-40">
        <table className="table">
          <thead>
            <tr>
              <th>Applicant</th>
              <th className="hidden sm:table-cell">Referred By</th>
              <th className="hidden sm:table-cell">Applied</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {applications.map((app) => (
              <tr key={app.id}>
                <td>
                  <div className="flex items-center gap-2">
                    <div>
                      <div className="font-medium">
                        <Link href={`/admin/applications/${app.id}`} className="hover:underline">
                          {app.profile.name}
                        </Link>
                      </div>
                      <div className="text-base-content/60 text-sm">{app.profile.email}</div>
                    </div>
                    {app.burning_man_before === false && (
                      <span className="badge badge-warning badge-sm" title="First-time Burning Man attendee">
                        First-time Burner
                      </span>
                    )}
                  </div>
                </td>
                <td className="hidden sm:table-cell">
                  {app.referred_by ? (
                    <span>{app.referred_by.name}</span>
                  ) : (
                    <span className="text-base-content/60">No referral</span>
                  )}
                </td>
                <td className="hidden sm:table-cell">
                  {formatDistanceToNow(new Date(app.created_at), {
                    addSuffix: true,
                  })}
                </td>
                <td>
                  <span className={`badge ${statusColors[app.status as keyof typeof statusColors] ?? ""}`}>
                    {app.status.replace("_", " ")}
                  </span>
                </td>
                <td>
                  <div className="dropdown dropdown-end">
                    <button type="button" tabIndex={0} className="btn btn-ghost btn-sm">
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    <ul className="dropdown-content menu z-[1] w-52 rounded-box bg-base-100 p-2 shadow">
                      <li>
                        <Link href={`/admin/applications/${app.id}`}>
                          <Eye className="h-4 w-4" />
                          View Details
                        </Link>
                      </li>
                      {["pending", "invite_sent"].includes(app.status) && (
                        <li className={!app.assigned_interviewer_id ? "disabled" : ""}>
                          <button
                            type="button"
                            onClick={() => handleSendInvite(app)}
                            disabled={!app.assigned_interviewer_id}
                            title={!app.assigned_interviewer_id ? "Assign an interviewer first" : undefined}
                          >
                            <Send className="h-4 w-4" />
                            {!app.assigned_interviewer_id
                              ? "Assign interviewer first"
                              : app.status === "invite_sent"
                                ? "Resend Interview Invite"
                                : "Send Interview Invite"}
                          </button>
                        </li>
                      )}
                      {feedback?.id === app.id && (
                        <li>
                          <span className={feedback.type === "success" ? "text-success" : "text-error"}>
                            {feedback.message}
                          </span>
                        </li>
                      )}
                      {["invite_sent", "interview_scheduled", "interviewed"].includes(app.status) && (
                        <>
                          <li>
                            <button type="button" onClick={() => handleApprove(app.id)}>
                              <Check className="h-4 w-4" />
                              Approve
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedApp(app);
                                rejectDialogRef.current?.showModal();
                              }}
                            >
                              <X className="h-4 w-4" />
                              Reject
                            </button>
                          </li>
                        </>
                      )}
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedApp(app);
                            noteDialogRef.current?.showModal();
                          }}
                        >
                          <MessageSquare className="h-4 w-4" />
                          Add Note
                        </button>
                      </li>
                    </ul>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add Note Dialog */}
      <dialog ref={noteDialogRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Add Interview Note</h3>
          <div className="mt-4 space-y-4">
            <textarea
              placeholder="Add your notes..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={4}
              className="textarea textarea-bordered w-full bg-base-200"
            />
            <button type="button" className="btn btn-primary" onClick={handleAddNote} disabled={!noteText}>
              Add Note
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* Reject Dialog */}
      <dialog ref={rejectDialogRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Reject Application</h3>
          <div className="mt-4 space-y-4">
            <textarea
              placeholder="Reason for rejection..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={4}
              className="textarea textarea-bordered w-full bg-base-200"
            />
            <button type="button" className="btn btn-error" onClick={handleReject} disabled={!rejectReason}>
              Reject Application
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
