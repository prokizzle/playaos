"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { Calendar, Check, MapPin, X } from "lucide-react";

interface DateOption {
  id: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  rsvp_count: number;
}

/** RSVP actions bound by the page to the scope it rendered (ADR-132). */
export interface MeetingRsvpActions {
  rsvp: (meetingId: string, dateOptionId: string) => Promise<Result<void>>;
  cancel: (meetingId: string) => Promise<Result<void>>;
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
  actions: MeetingRsvpActions;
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
    const result = await actions.rsvp(meeting.id, selectedOption);
    if (result.success === false) setError(result.error);
    setSubmitting(false);
  }

  async function handleCancel() {
    setSubmitting(true);
    setError(null);
    const result = await actions.cancel(meeting.id);
    if (result.success === false) {
      setError(result.error);
    } else {
      setSelectedOption(null);
    }
    setSubmitting(false);
  }

  return (
    <div className="card bg-base-100 shadow-sm">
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

        {error && (
          <p role="alert" className="mt-3 text-error text-sm">
            {error}
          </p>
        )}

        {/* Action buttons */}
        <div className="mt-3 flex gap-2">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleRsvp}
            disabled={!selectedOption || selectedOption === currentRsvpOptionId || submitting}
          >
            {submitting ? "Saving..." : hasRsvped ? "Change RSVP" : "RSVP"}
          </Button>

          {hasRsvped && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="gap-1"
              onClick={handleCancel}
              disabled={submitting}
            >
              <X className="h-3 w-3" />
              Cancel RSVP
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
