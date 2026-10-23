"use client";

import type { JSX } from "react";
import { useRef, useState } from "react";

import { CalendarPlus, Plus, Trash2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { pacificDateTimeToUtcIso } from "@/lib/meeting-time";

export interface MeetingFormActions {
  createMeeting: (formData: FormData) => Promise<Result<void>>;
}

interface MeetingFormProps {
  actions: MeetingFormActions;
}

interface DateOption {
  id: string;
  starts_at: string;
  ends_at: string;
  location: string;
}

function newDateOption(overrides: Partial<DateOption> = {}): DateOption {
  return { id: crypto.randomUUID(), starts_at: "", ends_at: "", location: "", ...overrides };
}

export const MeetingForm = ({ actions }: MeetingFormProps): JSX.Element => {
  const [dateOptions, setDateOptions] = useState<DateOption[]>([newDateOption()]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function addDateOption() {
    setDateOptions([...dateOptions, newDateOption()]);
  }

  function removeDateOption(index: number) {
    if (dateOptions.length <= 1) return;
    setDateOptions(dateOptions.filter((_, i) => i !== index));
  }

  function updateDateOption(index: number, field: keyof DateOption, value: string) {
    const updated = [...dateOptions];
    updated[index] = { ...updated[index], [field]: value };
    setDateOptions(updated);
  }

  async function handleSubmit(formData: FormData) {
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setFormError(null);

    // Inject date options as JSON. The datetime-local inputs are camp (Pacific)
    // wall-clock; convert them to UTC instants so a meeting typed as "11:00 AM"
    // is stored as 11:00 AM Pacific, not 11:00 UTC.
    const validOptions = dateOptions
      .filter((opt) => opt.starts_at)
      .map((opt) => ({
        ...opt,
        starts_at: pacificDateTimeToUtcIso(opt.starts_at),
        ends_at: opt.ends_at ? pacificDateTimeToUtcIso(opt.ends_at) : "",
      }));
    formData.set("date_options", JSON.stringify(validOptions));

    try {
      const result = await actions.createMeeting(formData);
      if (!result.success) {
        logError(result.error ?? "Failed to create meeting", { action: "meeting-form.create" });
        setFormError(result.error ?? "Failed to create meeting");
        return;
      }
    } catch (caughtError: unknown) {
      logError(caughtError, { action: "meeting-form.create" });
      setFormError("Failed to create meeting");
      return;
    } finally {
      setIsSubmitting(false);
    }

    // Reset form
    formRef.current?.reset();
    setDateOptions([newDateOption()]);
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h3 className="card-title flex items-center gap-2">
          <CalendarPlus className="h-5 w-5" />
          Create Meeting
        </h3>

        <form ref={formRef} action={handleSubmit} className="space-y-4">
          {formError && (
            <div role="alert" className="alert alert-error">
              <span>{formError}</span>
            </div>
          )}

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="meeting-title">
              Title
            </label>
            <input
              id="meeting-title"
              name="title"
              type="text"
              required
              className="input input-bordered w-full bg-base-200"
              placeholder="e.g., All-Hands Meeting"
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="meeting-description">
              Description
            </label>
            <textarea
              id="meeting-description"
              name="description"
              className="textarea textarea-bordered w-full bg-base-200"
              rows={3}
              placeholder="Agenda, details, etc."
            />
          </fieldset>

          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="meeting-target-group">
                Target Group
              </label>
              <select
                id="meeting-target-group"
                name="target_group"
                className="select select-bordered w-full bg-base-200"
              >
                <option value="all_members">All Members</option>
                <option value="admins">Admins</option>
                <option value="virgin_burners">Virgin Burners</option>
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend flex items-center gap-2">
                <input type="checkbox" name="is_mandatory" className="checkbox checkbox-sm" />
                Mandatory Meeting
              </label>
              <p className="text-base-content/60 text-xs">Members will see a persistent banner until they RSVP</p>
            </fieldset>
          </div>

          {/* Date Options */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-medium text-sm">Date & Time Options</span>
              <button type="button" onClick={addDateOption} className="btn btn-ghost btn-xs gap-1">
                <Plus className="h-3 w-3" />
                Add Option
              </button>
            </div>

            {dateOptions.map((opt, index) => (
              <div key={opt.id} className="rounded-lg border p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-base-content/60 text-xs">Option {index + 1}</span>
                  {dateOptions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeDateOption(index)}
                      className="btn btn-ghost btn-xs text-error"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  <input
                    type="datetime-local"
                    required
                    className="input input-bordered input-sm w-full bg-base-200"
                    value={opt.starts_at}
                    onChange={(e) => updateDateOption(index, "starts_at", e.target.value)}
                    placeholder="Start time"
                  />
                  <input
                    type="datetime-local"
                    className="input input-bordered input-sm w-full bg-base-200"
                    value={opt.ends_at}
                    onChange={(e) => updateDateOption(index, "ends_at", e.target.value)}
                    placeholder="End time (optional)"
                  />
                  <input
                    type="text"
                    className="input input-bordered input-sm w-full bg-base-200"
                    value={opt.location}
                    onChange={(e) => updateDateOption(index, "location", e.target.value)}
                    placeholder="Location (optional)"
                  />
                </div>
              </div>
            ))}
          </div>

          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <span className="loading loading-spinner loading-xs" />
                Creating...
              </>
            ) : (
              "Create Meeting"
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
