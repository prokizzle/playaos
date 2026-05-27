"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Calendar, Check, MapPin, X } from "lucide-react";

import { cancelRsvp, rsvpToMeeting } from "./actions";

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
}

export function MeetingRsvpCard({ meeting, currentRsvpOptionId }: MeetingRsvpCardProps) {
  const [selectedOption, setSelectedOption] = useState<string | null>(currentRsvpOptionId);
  const [submitting, setSubmitting] = useState(false);

  const hasRsvped = !!currentRsvpOptionId;

  async function handleRsvp() {
    if (!selectedOption) return;
    setSubmitting(true);
    await rsvpToMeeting(meeting.id, selectedOption);
    setSubmitting(false);
  }

  async function handleCancel() {
    setSubmitting(true);
    await cancelRsvp(meeting.id);
    setSelectedOption(null);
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
