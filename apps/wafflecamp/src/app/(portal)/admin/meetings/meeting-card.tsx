"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Calendar, ChevronDown, ChevronUp, MapPin, Trash2, Users } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { formatMeetingDateTime, formatMeetingRange } from "@/lib/meeting-time";

export interface MeetingCardActions {
  deleteMeeting: (meetingId: string) => Promise<Result<void>>;
}

interface RsvpUser {
  id: string;
  user: { id: string; name: string | null };
}

interface DateOption {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  rsvps: RsvpUser[];
}

interface Meeting {
  id: string;
  title: string;
  description: string | null;
  is_mandatory: boolean;
  target_group: string;
  created_at: string;
  date_options: DateOption[];
}

interface MeetingCardProps {
  meeting: Meeting;
  actions: MeetingCardActions;
}

export const MeetingCard = ({ meeting, actions }: MeetingCardProps): JSX.Element => {
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const totalRsvps = meeting.date_options.reduce((sum, opt) => sum + opt.rsvps.length, 0);

  async function handleDelete() {
    if (!confirming) {
      setConfirming(true);
      setDeleteError(null);
      return;
    }
    try {
      const result = await actions.deleteMeeting(meeting.id);
      if (!result.success) {
        logError(result.error ?? "Failed to delete meeting", {
          action: "meeting-card.delete",
          extra: { meetingId: meeting.id },
        });
        setDeleteError(result.error ?? "Failed to delete meeting");
      }
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "meeting-card.delete", extra: { meetingId: meeting.id } });
      setDeleteError("Failed to delete meeting");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="card-title text-lg">{meeting.title}</h3>
            <div className="mt-1 flex gap-2">
              {meeting.is_mandatory && <span className="badge badge-error badge-sm">Mandatory</span>}
              <span className="badge badge-outline badge-sm">
                {meeting.target_group === "virgin_burners"
                  ? "Virgin Burners"
                  : meeting.target_group === "admins"
                    ? "Admins"
                    : "All Members"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 text-base-content/60">
              <Users className="h-4 w-4" />
              <span className="text-sm">{totalRsvps} RSVPs</span>
            </div>
            <button
              type="button"
              onClick={handleDelete}
              className={`btn btn-ghost btn-sm ${confirming ? "btn-error" : ""}`}
              onBlur={() => setConfirming(false)}
            >
              <Trash2 className="h-4 w-4" />
              {confirming && "Confirm"}
            </button>
          </div>
        </div>

        {meeting.description && <p className="mt-2 text-base-content/60 text-sm">{meeting.description}</p>}
        {deleteError && (
          <div role="alert" className="alert alert-error mt-2 py-2">
            <span className="text-xs">{deleteError}</span>
          </div>
        )}

        {/* Date Options with RSVP counts */}
        <div className="mt-3 space-y-2">
          {meeting.date_options.map((opt) => (
            <div key={opt.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-primary" />
                <div>
                  <span className="text-sm">{formatMeetingRange(opt.starts_at, opt.ends_at)}</span>
                  {opt.location && (
                    <div className="flex items-center gap-1 text-base-content/50 text-xs">
                      <MapPin className="h-3 w-3" />
                      {opt.location}
                    </div>
                  )}
                </div>
              </div>
              <span className="badge badge-sm">{opt.rsvps.length} RSVPs</span>
            </div>
          ))}
        </div>

        {/* Expandable RSVP details */}
        {totalRsvps > 0 && (
          <div className="mt-2">
            <button type="button" onClick={() => setExpanded(!expanded)} className="btn btn-ghost btn-xs gap-1">
              {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {expanded ? "Hide" : "Show"} RSVP Details
            </button>

            {expanded && (
              <div className="mt-2 space-y-2">
                {meeting.date_options
                  .filter((opt) => opt.rsvps.length > 0)
                  .map((opt) => (
                    <div key={opt.id} className="rounded-lg border p-3">
                      <p className="mb-1 font-medium text-base-content/60 text-xs">
                        {formatMeetingDateTime(opt.starts_at)}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {opt.rsvps.map((rsvp) => (
                          <span key={rsvp.id} className="badge badge-outline badge-sm">
                            {rsvp.user.name ?? "Unknown"}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
