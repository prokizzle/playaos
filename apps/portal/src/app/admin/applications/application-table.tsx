"use client";

import { useRef, useState } from "react";

import Link from "next/link";

import { useToast } from "@playa-os/portal-ui/ui/toast";
import { Button } from "@playaos/ui-kit";
import { formatDistanceToNow } from "date-fns";
import { Check, Eye, MessageSquare, MoreHorizontal, Send, X } from "lucide-react";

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

const statusColors: Record<string, string> = {
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-primary",
  interviewed: "badge-secondary",
  approved: "badge-success",
  waitlisted: "badge-neutral",
  rejected: "badge-error",
};

export function ApplicationTable({ applications }: { applications: Application[] }) {
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [isApproving, setIsApproving] = useState(false);
  const noteDialogRef = useRef<HTMLDialogElement>(null);
  const rejectDialogRef = useRef<HTMLDialogElement>(null);
  const approveDialogRef = useRef<HTMLDialogElement>(null);
  const { toast } = useToast();

  async function handleSendInvite(id: string) {
    await sendInterviewInvite(id);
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

  async function handleReject() {
    if (selectedApp && rejectReason) {
      await rejectApplication(selectedApp.id, rejectReason);
      rejectDialogRef.current?.close();
      setRejectReason("");
    }
  }

  async function handleAddNote() {
    if (selectedApp && noteText) {
      await addInterviewNote(selectedApp.id, noteText);
      noteDialogRef.current?.close();
      setNoteText("");
    }
  }

  return (
    <>
      <div className="overflow-x-auto pb-40">
        <table className="table">
          <thead>
            <tr>
              <th>Applicant</th>
              <th>Referred By</th>
              <th>Applied</th>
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
                    {app.burningManBefore === false && (
                      <span className="badge badge-warning badge-sm" title="First-time Burning Man attendee">
                        First-time Burner
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  {app.referred_by ? (
                    <span>{app.referred_by.name}</span>
                  ) : (
                    <span className="text-base-content/60">No referral</span>
                  )}
                </td>
                <td>
                  {app.createdAt &&
                    formatDistanceToNow(new Date(app.createdAt), {
                      addSuffix: true,
                    })}
                </td>
                <td>
                  <span className={`badge ${statusColors[app.status] || ""}`}>{app.status.replace("_", " ")}</span>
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
                      {app.status === "pending" && (
                        <li>
                          <button type="button" onClick={() => handleSendInvite(app.id)}>
                            <Send className="h-4 w-4" />
                            Send Interview Invite
                          </button>
                        </li>
                      )}
                      {["invite_sent", "interview_scheduled", "interviewed"].includes(app.status) && (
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
