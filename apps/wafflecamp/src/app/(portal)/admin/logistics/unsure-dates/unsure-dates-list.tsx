"use client";

import type { JSX } from "react";
import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Mail, Send } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import { type AttendeeMissingTravelDates, summarizeMissingTravelDates } from "@/lib/queries/travel-dates";

export interface UnsureDatesListActions {
  sendDateNudge: (userId: string) => Promise<Result<{ sent: boolean; reason?: string }>>;
  sendBulkDateNudges: (userIds: string[]) => Promise<Result<{ sent?: number; failed?: number }>>;
}

interface UnsureDatesListProps {
  members: AttendeeMissingTravelDates[];
  actions: UnsureDatesListActions;
}

export const UnsureDatesList = ({ members, actions }: UnsureDatesListProps): JSX.Element => {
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
      try {
        const result = await actions.sendDateNudge(userId);
        if (result.success) {
          const member = members.find((m) => m.id === userId);
          const who = member?.name || member?.email;
          if (result.data?.sent === false) {
            // Their dates landed between page render and this click. Say so —
            // a green "Nudge sent" here would be a lie.
            setSuccessMessage(`No nudge needed — ${who} already has both dates set`);
            router.refresh();
          } else {
            setSuccessMessage(`Nudge sent to ${who}`);
          }
        } else {
          setError(result.error || "Failed to send nudge");
        }
      } catch (caughtError: unknown) {
        const message = caughtError instanceof Error ? caughtError.message : "Failed to send nudge";
        setError(message);
      } finally {
        setSendingId(null);
      }
    });
  }

  async function handleSendAll() {
    setSendingAll(true);
    setError(null);
    setSuccessMessage(null);

    startTransition(async () => {
      try {
        const ids = members.map((m) => m.id);
        const result = await actions.sendBulkDateNudges(ids);

        if (result.success) {
          const data = result.data;
          setSuccessMessage(
            `Nudges sent to ${data?.sent ?? 0} members${data?.failed ? ` (${data.failed} failed)` : ""}`,
          );
          router.refresh();
        } else {
          setError(result.error || "Failed to send bulk nudges");
        }
      } catch (caughtError: unknown) {
        const message = caughtError instanceof Error ? caughtError.message : "Failed to send bulk nudges";
        setError(message);
      } finally {
        setSendingAll(false);
      }
    });
  }

  const { missingArrival, missingDeparture, missingBoth } = summarizeMissingTravelDates(members);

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
        <div role="alert" className="alert alert-success">
          <span>{successMessage}</span>
        </div>
      )}
      {error && (
        <div role="alert" className="alert alert-error">
          <span>{error}</span>
        </div>
      )}

      {/* Bulk action */}
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary gap-2" onClick={handleSendAll} disabled={isPending}>
          {sendingAll ? <span className="loading loading-spinner loading-sm" /> : <Send className="h-4 w-4" />}
          Nudge All ({members.length})
        </button>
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
                <td className="text-base-content/60 text-sm">{member.email}</td>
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
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs gap-1"
                    onClick={() => handleSendNudge(member.id)}
                    disabled={isPending}
                  >
                    {isPending && sendingId === member.id ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <Mail className="h-4 w-4" />
                    )}
                    Nudge
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};
