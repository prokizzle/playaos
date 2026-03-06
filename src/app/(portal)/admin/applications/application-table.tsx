"use client";

import { useRef, useState } from "react";

import Link from "next/link";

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
  pending: "bg-yellow-100 text-yellow-800",
  invite_sent: "bg-blue-100 text-blue-800",
  interview_scheduled: "bg-purple-100 text-purple-800",
  interviewed: "bg-indigo-100 text-indigo-800",
  approved: "bg-green-100 text-green-800",
  waitlisted: "bg-orange-100 text-orange-800",
  rejected: "bg-red-100 text-red-800",
};

export function ApplicationTable({ applications }: { applications: Application[] }) {
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [noteText, setNoteText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const noteDialogRef = useRef<HTMLDialogElement>(null);
  const rejectDialogRef = useRef<HTMLDialogElement>(null);

  async function handleSendInvite(id: string) {
    await sendInterviewInvite(id);
  }

  async function handleApprove(id: string) {
    await approveApplication(id);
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
              className="textarea textarea-bordered w-full"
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
              className="textarea textarea-bordered w-full"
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
