"use client";

import { useRef, useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { Plus } from "lucide-react";

import { createEvent } from "./actions";

interface CreateEventFormProps {
  calendarId: string;
  onCreated?: () => void;
}

export function CreateEventForm({ calendarId, onCreated }: CreateEventFormProps) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    const summary = formData.get("summary") as string;
    const description = formData.get("description") as string;
    const location = formData.get("location") as string;
    const startDate = formData.get("startDate") as string;
    const endDate = formData.get("endDate") as string;
    const allDay = formData.get("allDay") === "on";

    if (!summary || !startDate || !endDate) {
      setMessage({ type: "error", text: "Title, start, and end are required." });
      return;
    }

    // datetime-local values come back as timezone-less local strings
    // (e.g. "2026-08-30T09:00"). Convert to absolute ISO in the browser
    // so the server (which may be in UTC) doesn't reinterpret them as
    // server-local time.
    const startIso = new Date(startDate).toISOString();
    const endIso = new Date(endDate).toISOString();

    startTransition(async () => {
      const result = await createEvent(calendarId, {
        summary,
        description: description || undefined,
        location: location || undefined,
        startDate: startIso,
        endDate: endIso,
        allDay,
      });

      if (result.success) {
        setMessage({ type: "success", text: "Event created!" });
        formRef.current?.reset();
        onCreated?.();
      } else {
        setMessage({ type: "error", text: result.error });
      }
    });
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="card bg-base-100 shadow">
      <div className="card-body gap-4">
        <h3 className="font-semibold">Create Event</h3>

        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"} py-2 text-sm`}>
            {message.text}
          </div>
        )}

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="summary">
            Title
          </label>
          <input
            type="text"
            id="summary"
            name="summary"
            required
            className="input input-bordered w-full bg-base-200"
            placeholder="Camp meeting, build day, etc."
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="description">
            Description
          </label>
          <textarea
            id="description"
            name="description"
            className="textarea textarea-bordered w-full bg-base-200"
            rows={2}
            placeholder="Optional details"
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="location">
            Location
          </label>
          <input
            type="text"
            id="location"
            name="location"
            className="input input-bordered w-full bg-base-200"
            placeholder="Optional location"
          />
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <input type="checkbox" id="allDay" name="allDay" className="checkbox checkbox-sm" />
          <label htmlFor="allDay" className="text-sm">
            All-day event
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="startDate">
              Start
            </label>
            <input
              type="datetime-local"
              id="startDate"
              name="startDate"
              required
              className="input input-bordered w-full bg-base-200"
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="endDate">
              End
            </label>
            <input
              type="datetime-local"
              id="endDate"
              name="endDate"
              required
              className="input input-bordered w-full bg-base-200"
            />
          </fieldset>
        </div>

        <Button
          variant="primary"
          size="sm"
          className="w-full sm:w-auto sm:self-start"
          type="submit"
          loading={isPending}
        >
          {isPending ? (
            "Creating..."
          ) : (
            <>
              <Plus className="h-4 w-4" />
              Create Event
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
