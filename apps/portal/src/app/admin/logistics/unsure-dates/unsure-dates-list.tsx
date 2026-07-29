"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Mail, Send } from "lucide-react";

import { sendBulkDateNudges, sendDateNudge } from "./actions";

interface UnsureMember {
  id: string;
  email: string | null;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

interface UnsureDatesListProps {
  members: UnsureMember[];
}

export function UnsureDatesList({ members }: UnsureDatesListProps) {
  const [isPending, startTransition] = useTransition();
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendingAll, setSendingAll] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleSendNudge(userId: string) {
    setSendingId(userId);
    setError(null);
    setSuccessMessage(null);

    startTransition(async () => {
      const result = await sendDateNudge(userId);
      setSendingId(null);

      if (result.success) {
        const member = members.find((m) => m.id === userId);
        setSuccessMessage(`Nudge sent to ${member?.name || member?.email}`);
      } else {
        setError(result.error || "Failed to send nudge");
      }
    });
  }

  async function handleSendAll() {
    setSendingAll(true);
    setError(null);
    setSuccessMessage(null);

    startTransition(async () => {
      const ids = members.map((m) => m.id);
      const result = await sendBulkDateNudges(ids);
      setSendingAll(false);

      if (result.success) {
        const data = result.data as { sent?: number; failed?: number } | undefined;
        setSuccessMessage(`Nudges sent to ${data?.sent ?? 0} members${data?.failed ? ` (${data.failed} failed)` : ""}`);
        router.refresh();
      } else {
        setError(result.error || "Failed to send bulk nudges");
      }
    });
  }

  const missingArrival = members.filter((m) => !m.arrival_date).length;
  const missingDeparture = members.filter((m) => !m.departure_date).length;
  const missingBoth = members.filter((m) => !m.arrival_date && !m.departure_date).length;

  return (
    <>
      {/* Stats */}
      <div className="stats shadow">
        <div className="stat">
          <div className="stat-title">Total Unsure</div>
          <div className="stat-value">{members.length}</div>
        </div>
        <div className="stat">
          <div className="stat-title">Missing Arrival</div>
          <div className="stat-value text-warning">{missingArrival}</div>
        </div>
        <div className="stat">
          <div className="stat-title">Missing Departure</div>
          <div className="stat-value text-warning">{missingDeparture}</div>
        </div>
        <div className="stat">
          <div className="stat-title">Missing Both</div>
          <div className="stat-value text-error">{missingBoth}</div>
        </div>
      </div>

      {/* Alerts */}
      {successMessage && (
        <div className="alert alert-success">
          <span>{successMessage}</span>
        </div>
      )}
      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
        </div>
      )}

      {/* Bulk action */}
      <div className="flex justify-end">
        <Button variant="primary" className="gap-2" loading={isPending} onClick={handleSendAll}>
          {sendingAll ? <span className="loading loading-spinner loading-sm" /> : <Send className="h-4 w-4" />}
          Nudge All ({members.length})
        </Button>
      </div>

      {/* Member list */}
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Arrival</th>
              <th>Departure</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <td className="font-medium">{member.name || "Unknown"}</td>
                <td className="text-base-content/60 text-sm">{member.email ?? "No email on file"}</td>
                <td>
                  {member.arrival_date ? (
                    <span className="badge badge-success badge-sm">{member.arrival_date}</span>
                  ) : (
                    <span className="badge badge-warning badge-sm">Unsure</span>
                  )}
                </td>
                <td>
                  {member.departure_date ? (
                    <span className="badge badge-success badge-sm">{member.departure_date}</span>
                  ) : (
                    <span className="badge badge-warning badge-sm">Unsure</span>
                  )}
                </td>
                <td className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1"
                    loading={isPending}
                    onClick={() => handleSendNudge(member.id)}
                  >
                    {isPending && sendingId === member.id ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <Mail className="h-4 w-4" />
                    )}
                    Nudge
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
