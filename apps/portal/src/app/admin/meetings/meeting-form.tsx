"use client";

import { useId, useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button, Card, Checkbox, Field, Input, Select, Textarea } from "@playaos/ui-kit";
import { CalendarPlus, Plus, Trash2 } from "lucide-react";

interface MeetingFormActions {
  createMeeting: (formData: FormData) => Promise<Result<void>>;
}

interface DateOption {
  id: string;
  starts_at: string;
  ends_at: string;
  location: string;
}

function newDateOption(id: string, overrides: Partial<DateOption> = {}): DateOption {
  return { id, starts_at: "", ends_at: "", location: "", ...overrides };
}

export function MeetingForm({ actions }: { actions: MeetingFormActions }) {
  const idPrefix = useId();
  const seq = useRef(0);
  const [dateOptions, setDateOptions] = useState<DateOption[]>(() => [newDateOption(`${idPrefix}-0`)]);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function addDateOption() {
    seq.current += 1;
    setDateOptions([...dateOptions, newDateOption(`${idPrefix}-${seq.current}`)]);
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
    setError(null);
    // Inject date options as JSON into the form data
    const validOptions = dateOptions.filter((opt) => opt.starts_at);
    formData.set("date_options", JSON.stringify(validOptions));

    const result = await actions.createMeeting(formData);
    if (!result.success) {
      setError(result.error);
      return;
    }

    // Reset form
    formRef.current?.reset();
    seq.current = 0;
    setDateOptions([newDateOption(`${idPrefix}-0`)]);
  }

  return (
    // No `title` prop — the original renders an `<h3>` inline inside the
    // body (no header band), so we render the heading as the first child
    // for visual parity. Kit's Card title would force an `<h2>` in a
    // separate header band, changing the visual.
    <Card>
      <h3 className="card-title flex items-center gap-2">
        <CalendarPlus className="h-5 w-5" />
        Create Meeting
      </h3>

      <form ref={formRef} action={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <Field htmlFor="meeting-title" label="Title">
          <Input id="meeting-title" name="title" type="text" required placeholder="e.g., All-Hands Meeting" />
        </Field>

        <Field htmlFor="meeting-description" label="Description">
          <Textarea id="meeting-description" name="description" rows={3} placeholder="Agenda, details, etc." />
        </Field>

        <div className="grid gap-4 md:grid-cols-2">
          <Field htmlFor="meeting-target-group" label="Target Group">
            <Select id="meeting-target-group" name="target_group">
              <option value="all_members">All Members</option>
              <option value="admins">Admins</option>
              <option value="virgin_burners">Virgin Burners</option>
            </Select>
          </Field>

          {/* Description text (`text-xs` smaller than the kit's default
              `text-sm`) overrides the default via tailwind-merge to match
              the original visual exactly. */}
          <Checkbox
            name="is_mandatory"
            label="Mandatory Meeting"
            description="Members will see a persistent banner until they RSVP"
            size="sm"
            labelClassName="fieldset-legend"
            descriptionClassName="text-xs"
          />
        </div>

        {/* Date Options sub-list. The pattern (controlled state + add/remove
            row controls) is a candidate for a future `RepeatableField`
            molecule if it recurs. Per PLA-448's out-of-scope list,
            keeping it inline for now. */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-medium text-sm">Date & Time Options</span>
            <Button type="button" variant="ghost" size="xs" onClick={addDateOption} className="gap-1">
              <Plus className="h-3 w-3" />
              Add Option
            </Button>
          </div>

          {dateOptions.map((opt, index) => (
            <div key={opt.id} className="rounded-lg border border-base-300 bg-base-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-base-content/60 text-xs">Option {index + 1}</span>
                {dateOptions.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => removeDateOption(index)}
                    className="text-error"
                    aria-label={`Remove option ${index + 1}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                )}
              </div>
              <div className="grid gap-2 md:grid-cols-3">
                <Field htmlFor={`meeting-opt-${opt.id}-start`} label={`Option ${index + 1} start time`}>
                  <Input
                    id={`meeting-opt-${opt.id}-start`}
                    type="datetime-local"
                    inputSize="sm"
                    required
                    value={opt.starts_at}
                    onChange={(e) => updateDateOption(index, "starts_at", e.target.value)}
                    placeholder="Start time"
                  />
                </Field>
                <Field htmlFor={`meeting-opt-${opt.id}-end`} label={`Option ${index + 1} end time`}>
                  <Input
                    id={`meeting-opt-${opt.id}-end`}
                    type="datetime-local"
                    inputSize="sm"
                    value={opt.ends_at}
                    onChange={(e) => updateDateOption(index, "ends_at", e.target.value)}
                    placeholder="End time (optional)"
                  />
                </Field>
                <Field htmlFor={`meeting-opt-${opt.id}-location`} label={`Option ${index + 1} location`}>
                  <Input
                    id={`meeting-opt-${opt.id}-location`}
                    type="text"
                    inputSize="sm"
                    value={opt.location}
                    onChange={(e) => updateDateOption(index, "location", e.target.value)}
                    placeholder="Location (optional)"
                  />
                </Field>
              </div>
            </div>
          ))}
        </div>

        <Button type="submit">Create Meeting</Button>
      </form>
    </Card>
  );
}
