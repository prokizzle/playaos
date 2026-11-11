"use client";

import { useRef, useState } from "react";

import Link from "next/link";

import { useToast } from "@playa-os/portal-ui/ui/toast";
import { Button } from "@playaos/ui-kit";
import { formatDistanceToNow } from "date-fns";
import { Check, Eye, MessageSquare, MoreHorizontal, Send, X } from "lucide-react";

import { getStatusColor, getStatusLabel } from "../members/member-status";
import { addInterviewNote, approveApplication, rejectApplication, sendInterviewInvite } from "./actions";

interface Application {
  id: string;
  status: string;
  whyJoin: string | null;
  burningManBefore: boolean | null;
  interviewerNotes: unknown[] | null;
  createdAt: Date | string | null;
  profile: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
  };
  referred_by?: {
    id: string;
    name: string | null;
  } | null;
}

/** The message of a refused action result (`{ error }`), or null when it succeeded. */
function refusal(result: unknown): string | null {
  if (result && typeof result === "object" && "error" in result) {
    const { error } = result as { error: unknown };
    if (typeof error === "string" && error) return error;
  }
  return null;
}

export function ApplicationTable({
  applications,
  readOnly = false,
}: {
  applications: Application[];
  readOnly?: boolean;
}) {
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const noteDialogRef = useRef<HTMLDialogElement>(null);
  const rejectDialogRef = useRef<HTMLDialogElement>(null);
  const approveDialogRef = useRef<HTMLDialogElement>(null);
  const { toast } = useToast();

  async function handleSendInvite(id: string) {
    try {
      const error = refusal(await sendInterviewInvite(id));
      if (error) {
        toast(error, "error");
        return;
      }
      toast("Vibe check invite sent", "success");
    } catch {
      toast("Failed to send vibe check invite", "error");
    }
  }

  async function handleApprove() {
    if (!selectedApp || isApproving) return;
    setIsApproving(true);
    try {
      const result = await approveApplication(selectedApp.id);
      if (result && "error" in result && result.error) {
        toast(result.error, "error");
        return;
      }
      toast("Application approved", "success");
      approveDialogRef.current?.close();
    } catch {
      toast("Failed to approve application", "error");
    } finally {
      setIsApproving(false);
    }
  }

  // A refused write keeps its dialog open with the typed text, and shows why.
  async function handleReject() {
    if (!selectedApp || !rejectReason) return;
    setRejectError(null);
    try {
      const error = refusal(await rejectApplication(selectedApp.id, rejectReason));
      if (error) {
        setRejectError(error);
        return;
      }
    } catch {
      setRejectError("Failed to reject application");
      return;
    }
    rejectDialogRef.current?.close();
    setRejectReason("");
  }

  async function handleAddNote() {
    if (!selectedApp || !noteText) return;
    setNoteError(null);
    try {
      const error = refusal(await addInterviewNote(selectedApp.id, noteText));
      if (error) {
        setNoteError(error);
        return;
      }
    } catch {
      setNoteError("Failed to add note");
      return;
    }
    noteDialogRef.current?.close();
    setNoteText("");
  }

  return (
    <>
      <div className="overflow-x-auto pb-40">
        <table className="table">
          <thead>
            <tr>
              <th>Applicant</th>
              <th className="hidden md:table-cell">Referred By</th>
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
                      <div className="text-base-content/60 text-sm">{app.profile.email ?? "No email on file"}</div>
                    </div>
                    {app.burningManBefore === false && (
                      <span className="badge badge-warning badge-sm" title="First-time Burning Man attendee">
                        First-time Burner
                      </span>
                    )}
                  </div>
                </td>
                <td className="hidden md:table-cell">
                  {app.referred_by ? (
                    <span>{app.referred_by.name}</span>
                  ) : (
                    <span className="text-base-content/60">No referral</span>
                  )}
                </td>
                <td className="hidden sm:table-cell">
                  {app.createdAt &&
                    formatDistanceToNow(new Date(app.createdAt), {
                      addSuffix: true,
                    })}
                </td>
                <td>
                  <span className={`badge ${getStatusColor(app.status)}`}>{getStatusLabel(app.status)}</span>
                </td>
                <td>
                  <div className="dropdown dropdown-end">
                    <Button variant="ghost" size="sm" tabIndex={0}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                    <ul className="dropdown-content menu z-[1] w-52 rounded-box bg-base-100 p-2 shadow">
                      <li>
                        <Link href={`/admin/applications/${app.id}`}>
                          <Eye className="h-4 w-4" />
                          View Details
                        </Link>
                      </li>
                      {!readOnly && app.status === "pending" && (
                        <li>
                          <button type="button" onClick={() => handleSendInvite(app.id)}>
                            <Send className="h-4 w-4" />
                            Send Vibe Check Invite
                          </button>
                        </li>
                      )}
                      {!readOnly && ["invite_sent", "interview_scheduled", "interviewed"].includes(app.status) && (
                        <>
                          <li>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedApp(app);
                                approveDialogRef.current?.showModal();
                              }}
                            >
                              <Check className="h-4 w-4" />
                              Approve
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedApp(app);
                                setRejectError(null);
                                rejectDialogRef.current?.showModal();
                              }}
                            >
                              <X className="h-4 w-4" />
                              Reject
                            </button>
                          </li>
                        </>
                      )}
                      {!readOnly && (
                        <li>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedApp(app);
                              setNoteError(null);
                              noteDialogRef.current?.showModal();
                            }}
                          >
                            <MessageSquare className="h-4 w-4" />
                            Add Note
                          </button>
                        </li>
                      )}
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
          <h3 className="font-bold text-lg">Add Vibe Check Note</h3>
          <div className="mt-4 space-y-4">
            <textarea
              placeholder="Add your notes..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={4}
              className="textarea textarea-bordered w-full bg-base-200"
            />
            {noteError && (
              <p role="alert" className="text-error text-sm">
                {noteError}
              </p>
            )}
            <Button variant="primary" disabled={!noteText} onClick={handleAddNote}>
              Add Note
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* Approve Confirmation Dialog */}
      <dialog ref={approveDialogRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Approve this application?</h3>
          <p className="py-4 text-base-content/70 text-sm">
            {selectedApp?.profile.name ?? "The applicant"} will be approved and notified by email. This cannot be
            undone.
          </p>
          <div className="modal-action">
            <form method="dialog">
              <Button variant="ghost" type="submit">
                Cancel
              </Button>
            </form>
            <Button
              variant="success"
              loading={isApproving}
              disabled={!selectedApp || isApproving}
              onClick={handleApprove}
            >
              Approve Application
            </Button>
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
            {rejectError && (
              <p role="alert" className="text-error text-sm">
                {rejectError}
              </p>
            )}
            <Button variant="error" disabled={!rejectReason} onClick={handleReject}>
              Reject Application
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
