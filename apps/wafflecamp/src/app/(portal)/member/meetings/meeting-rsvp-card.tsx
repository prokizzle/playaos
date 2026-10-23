"use client";

import { useState } from "react";

import { Calendar, Check, MapPin, X } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import { formatMeetingRange } from "@/lib/meeting-time";

export interface MeetingRsvpCardActions {
  rsvpToMeeting: (meetingId: string, dateOptionId: string) => Promise<Result<void>>;
  cancelRsvp: (meetingId: string) => Promise<Result<void>>;
}

interface DateOption {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  rsvp_count: number;
}

interface MeetingRsvpCardProps {
  meeting: {
    id: string;
    title: string;
    description: string | null;
    is_mandatory: boolean;
    target_group: string;
    date_options: DateOption[];
  };
  currentRsvpOptionId: string | null;
  actions: MeetingRsvpCardActions;
}

export function MeetingRsvpCard({ meeting, currentRsvpOptionId, actions }: MeetingRsvpCardProps) {
  const [selectedOption, setSelectedOption] = useState<string | null>(currentRsvpOptionId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasRsvped = !!currentRsvpOptionId;

  async function handleRsvp() {
    if (!selectedOption) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await actions.rsvpToMeeting(meeting.id, selectedOption);
      if (!result.success) {
        setError(result.error);
      }
    } catch {
      setError("Unable to save RSVP right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    setSubmitting(true);
    setError(null);
    try {
      const result = await actions.cancelRsvp(meeting.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSelectedOption(null);
    } catch {
      setError("Unable to cancel RSVP right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="card-title text-lg">{meeting.title}</h3>
            <div className="mt-1 flex gap-2">
              {meeting.is_mandatory && <span className="badge badge-error badge-sm">Required</span>}
              {hasRsvped && (
                <span className="badge badge-success badge-sm gap-1">
                  <Check className="h-3 w-3" />
                  RSVPed
                </span>
              )}
            </div>
          </div>
        </div>

        {meeting.description && <p className="mt-2 text-base-content/60 text-sm">{meeting.description}</p>}

        {/* Date option radio buttons */}
        <div className="mt-3 space-y-2">
          <span className="font-medium text-sm">Choose your preferred time:</span>
          {meeting.date_options.map((opt) => (
            <label
              key={opt.id}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                selectedOption === opt.id ? "border-primary bg-primary/5" : "hover:bg-base-200"
              }`}
            >
              <input
                type="radio"
                name={`rsvp-${meeting.id}`}
                value={opt.id}
                checked={selectedOption === opt.id}
                onChange={() => setSelectedOption(opt.id)}
                className="radio radio-primary radio-sm"
              />
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  <span className="text-sm">{formatMeetingRange(opt.starts_at, opt.ends_at)}</span>
                </div>
                {opt.location && (
                  <div className="mt-1 flex items-center gap-1 text-base-content/50 text-xs">
                    <MapPin className="h-3 w-3" />
                    {opt.location}
                  </div>
                )}
              </div>
              <span className="text-base-content/40 text-xs">{opt.rsvp_count} going</span>
            </label>
          ))}
        </div>

        {/* Action buttons */}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={handleRsvp}
            disabled={!selectedOption || selectedOption === currentRsvpOptionId || submitting}
            className="btn btn-primary btn-sm"
          >
            {submitting ? "Saving..." : hasRsvped ? "Change RSVP" : "RSVP"}
          </button>

          {hasRsvped && (
            <button type="button" onClick={handleCancel} disabled={submitting} className="btn btn-ghost btn-sm gap-1">
              <X className="h-3 w-3" />
              Cancel RSVP
            </button>
          )}
        </div>
        {error && (
          <div role="alert" className="alert alert-error mt-2 py-2">
            <span className="text-xs">{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
