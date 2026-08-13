"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { Calendar, ChevronDown, ChevronUp, MapPin, Trash2, Users } from "lucide-react";

interface MeetingCardActions {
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
  isMandatory: boolean;
  targetGroup: string;
  createdAt: string;
  date_options: DateOption[];
}

export function MeetingCard({ meeting, actions }: { meeting: Meeting; actions: MeetingCardActions }) {
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalRsvps = meeting.date_options.reduce((sum, opt) => sum + opt.rsvps.length, 0);

  async function handleDelete() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setError(null);
    const result = await actions.deleteMeeting(meeting.id);
    setConfirming(false);
    if (!result.success) {
      setError(result.error);
    }
  }

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="card-title text-lg">{meeting.title}</h3>
            <div className="mt-1 flex gap-2">
              {meeting.isMandatory && <span className="badge badge-error badge-sm">Mandatory</span>}
              <span className="badge badge-outline badge-sm">
                {meeting.targetGroup === "virgin_burners"
                  ? "Virgin Burners"
                  : meeting.targetGroup === "admins"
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
            <Button
              variant={confirming ? "error" : "ghost"}
              size="sm"
              onClick={handleDelete}
              onBlur={() => setConfirming(false)}
              aria-label={
                confirming ? `Confirm delete meeting "${meeting.title}"` : `Delete meeting "${meeting.title}"`
              }
            >
              <Trash2 className="h-4 w-4" />
              {confirming && "Confirm"}
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" className="alert alert-error mt-2 text-sm">
            <span>{error}</span>
          </div>
        )}

        {meeting.description && <p className="mt-2 text-base-content/60 text-sm">{meeting.description}</p>}

        {/* Date Options with RSVP counts */}
        <div className="mt-3 space-y-2">
          {meeting.date_options.map((opt) => (
            <div key={opt.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
              <div className="flex items-center gap-3">
                <Calendar className="h-4 w-4 text-primary" />
                <div>
                  <span className="text-sm">
                    {new Date(opt.starts_at).toLocaleDateString("en-US", {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                    {opt.ends_at && (
                      <>
                        {" - "}
                        {new Date(opt.ends_at).toLocaleTimeString("en-US", {
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </>
                    )}
                  </span>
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
            <Button variant="ghost" size="xs" className="gap-1" onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {expanded ? "Hide" : "Show"} RSVP Details
            </Button>

            {expanded && (
              <div className="mt-2 space-y-2">
                {meeting.date_options
                  .filter((opt) => opt.rsvps.length > 0)
                  .map((opt) => (
                    <div key={opt.id} className="rounded-lg border p-3">
                      <p className="mb-1 font-medium text-base-content/60 text-xs">
                        {new Date(opt.starts_at).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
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
}
