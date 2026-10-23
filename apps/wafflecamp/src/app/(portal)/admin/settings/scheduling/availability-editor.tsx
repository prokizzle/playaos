"use client";

import { useState, useTransition } from "react";

import { format, parse } from "date-fns";
import { Loader2, Plus, Trash2 } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface AvailabilityEditorActions {
  updateAvailability: (
    interviewerId: string,
    input: { day_of_week: number; start_time: string; end_time: string; timezone: string },
  ) => Promise<Result<AvailabilityPattern>>;
  deleteAvailability: (availabilityId: string) => Promise<Result<void>>;
  addOverride: (
    interviewerId: string,
    input: {
      override_date: string;
      override_type: "block" | "available";
      start_time: string | null;
      end_time: string | null;
    },
  ) => Promise<Result<AvailabilityOverride>>;
  deleteOverride: (overrideId: string) => Promise<Result<void>>;
}

const DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

interface AvailabilityPattern {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  timezone: string;
}

interface AvailabilityOverride {
  id: string;
  override_date: string;
  override_type: string;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
}

interface AvailabilityEditorProps {
  interviewerId: string;
  initialPatterns: AvailabilityPattern[];
  initialOverrides: AvailabilityOverride[];
  actions: AvailabilityEditorActions;
}

export function AvailabilityEditor({
  interviewerId,
  initialPatterns,
  initialOverrides,
  actions,
}: AvailabilityEditorProps) {
  const [patterns, setPatterns] = useState(initialPatterns);
  const [overrides, setOverrides] = useState(initialOverrides);
  const [isPending, startTransition] = useTransition();

  // New pattern form state
  const [newDay, setNewDay] = useState(1);
  const [newStart, setNewStart] = useState("09:00");
  const [newEnd, setNewEnd] = useState("17:00");

  // New override form state
  const [overrideDate, setOverrideDate] = useState("");
  const [overrideType, setOverrideType] = useState<"block" | "available">("block");
  const [overrideStart, setOverrideStart] = useState("09:00");
  const [overrideEnd, setOverrideEnd] = useState("17:00");

  function formatTime(time: string): string {
    try {
      const parsed = parse(time, "HH:mm:ss", new Date());
      return format(parsed, "h:mm a");
    } catch {
      return time;
    }
  }

  async function handleAddPattern() {
    startTransition(async () => {
      const result = await actions.updateAvailability(interviewerId, {
        day_of_week: newDay,
        start_time: `${newStart}:00`,
        end_time: `${newEnd}:00`,
        timezone: "America/Los_Angeles",
      });

      if (result.success && result.data) {
        setPatterns((prev) => [...prev, result.data]);
      }
    });
  }

  async function handleDeletePattern(id: string) {
    if (!confirm("Remove this availability window?")) return;

    startTransition(async () => {
      const result = await actions.deleteAvailability(id);
      if (result.success) {
        setPatterns((prev) => prev.filter((p) => p.id !== id));
      }
    });
  }

  async function handleAddOverride() {
    if (!overrideDate) return;

    startTransition(async () => {
      const result = await actions.addOverride(interviewerId, {
        override_date: overrideDate,
        override_type: overrideType,
        start_time: overrideType === "available" ? `${overrideStart}:00` : null,
        end_time: overrideType === "available" ? `${overrideEnd}:00` : null,
      });

      if (result.success && result.data) {
        setOverrides((prev) => [...prev, result.data]);
        setOverrideDate("");
      }
    });
  }

  async function handleDeleteOverride(id: string) {
    startTransition(async () => {
      const result = await actions.deleteOverride(id);
      if (result.success) {
        setOverrides((prev) => prev.filter((o) => o.id !== id));
      }
    });
  }

  // Group patterns by day
  const patternsByDay = DAYS.map((day) => ({
    ...day,
    patterns: patterns.filter((p) => p.day_of_week === day.value),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-4 font-medium text-base-content">Weekly Schedule</h3>
        <div className="space-y-3">
          {patternsByDay.map((day) => (
            <div key={day.value} className="flex items-start gap-4">
              <div className="w-28 pt-2 font-medium text-base-content/70 text-sm">{day.label}</div>
              <div className="flex-1 space-y-2">
                {day.patterns.length === 0 ? (
                  <span className="text-base-content/50 text-sm">Not available</span>
                ) : (
                  day.patterns.map((pattern) => (
                    <div
                      key={pattern.id}
                      className="mr-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-primary text-sm"
                    >
                      {formatTime(pattern.start_time)} - {formatTime(pattern.end_time)}
                      <button
                        type="button"
                        onClick={() => handleDeletePattern(pattern.id)}
                        className="hover:text-error"
                        disabled={isPending}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add pattern form */}
        <div className="mt-6 rounded-lg bg-base-200 p-4">
          <h4 className="mb-3 font-medium text-base-content text-sm">Add Availability Window</h4>
          <div className="flex flex-wrap items-end gap-3">
            <select
              value={newDay}
              onChange={(e) => setNewDay(Number(e.target.value))}
              className="select select-bordered select-sm bg-base-200"
            >
              {DAYS.map((day) => (
                <option key={day.value} value={day.value}>
                  {day.label}
                </option>
              ))}
            </select>
            <input
              type="time"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              className="input input-bordered input-sm bg-base-200"
            />
            <span className="text-base-content/60">to</span>
            <input
              type="time"
              value={newEnd}
              onChange={(e) => setNewEnd(e.target.value)}
              className="input input-bordered input-sm bg-base-200"
            />
            <button type="button" onClick={handleAddPattern} disabled={isPending} className="btn btn-primary btn-sm">
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add
            </button>
          </div>
        </div>
      </div>
      <div>
        <h3 className="mb-4 font-medium text-base-content">Date Overrides</h3>
        <p className="mb-4 text-base-content/70 text-sm">
          Block specific dates or add one-time availability outside your regular schedule.
        </p>

        {overrides.length > 0 && (
          <div className="mb-4 space-y-2">
            {overrides.map((override) => (
              <div
                key={override.id}
                className={`flex items-center justify-between rounded-lg border p-3 ${
                  override.override_type === "block" ? "border-error/30 bg-error/10" : "border-success/30 bg-success/10"
                }`}
              >
                <div>
                  <span className="font-medium">
                    {format(new Date(`${override.override_date}T12:00:00`), "EEEE, MMM d, yyyy")}
                  </span>
                  {override.override_type === "block" ? (
                    <span className="ml-2 text-error text-sm">Blocked</span>
                  ) : (
                    <span className="ml-2 text-sm text-success">
                      Available {override.start_time ? formatTime(override.start_time) : ""} -{" "}
                      {override.end_time ? formatTime(override.end_time) : ""}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteOverride(override.id)}
                  disabled={isPending}
                  className="btn btn-ghost btn-sm text-error"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add override form */}
        <div className="rounded-lg bg-base-200 p-4">
          <h4 className="mb-3 font-medium text-base-content text-sm">Add Override</h4>
          <div className="flex flex-wrap items-end gap-3">
            <input
              type="date"
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
              className="input input-bordered input-sm bg-base-200"
              min={format(new Date(), "yyyy-MM-dd")}
            />
            <select
              value={overrideType}
              onChange={(e) => setOverrideType(e.target.value as "block" | "available")}
              className="select select-bordered select-sm bg-base-200"
            >
              <option value="block">Block entire day</option>
              <option value="available">Add availability</option>
            </select>
            {overrideType === "available" && (
              <>
                <input
                  type="time"
                  value={overrideStart}
                  onChange={(e) => setOverrideStart(e.target.value)}
                  className="input input-bordered input-sm bg-base-200"
                />
                <span className="text-base-content/60">to</span>
                <input
                  type="time"
                  value={overrideEnd}
                  onChange={(e) => setOverrideEnd(e.target.value)}
                  className="input input-bordered input-sm bg-base-200"
                />
              </>
            )}
            <button
              type="button"
              onClick={handleAddOverride}
              disabled={isPending || !overrideDate}
              className="btn btn-primary btn-sm"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add Override
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
