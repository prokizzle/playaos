"use client";

import { useMemo, useState } from "react";

import { Moon, Sun, Sunrise } from "lucide-react";

export interface DailyHeadcountRow {
  dateValue: string | null;
  totalPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
  dairyFree: number | null;
  nutAllergies: number | null;
}

interface MealsSectionProps {
  days: DailyHeadcountRow[];
}

function formatDate(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export function MealsSection({ days }: MealsSectionProps) {
  const sortedDays = useMemo(
    () => [...days].filter((d) => d.dateValue).sort((a, b) => (a.dateValue ?? "").localeCompare(b.dateValue ?? "")),
    [days],
  );
  const [pickedDate, setSelectedDate] = useState<string | null>(sortedDays[0]?.dateValue ?? null);
  // A soft navigation to another event keeps this component mounted with new rows. A picked date
  // that is not in the new rows falls back to the first day instead of showing nothing.
  const selectedDate = sortedDays.some((d) => d.dateValue === pickedDate)
    ? pickedDate
    : (sortedDays[0]?.dateValue ?? null);

  const selectedDay = useMemo(
    () => sortedDays.find((d) => d.dateValue === selectedDate) ?? null,
    [sortedDays, selectedDate],
  );

  return (
    <div className="space-y-4">
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="meals-day">
          Day
        </label>
        <select
          id="meals-day"
          className="select select-bordered w-full max-w-xs bg-base-200"
          value={selectedDate ?? ""}
          onChange={(e) => setSelectedDate(e.target.value || null)}
        >
          {sortedDays.map((d) => (
            <option key={d.dateValue} value={d.dateValue ?? ""}>
              {formatDate(d.dateValue ?? "")}
            </option>
          ))}
        </select>
      </fieldset>

      {selectedDay ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sunrise className="h-4 w-4" />
                <span>Breakfast</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.totalPresent ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sun className="h-4 w-4" />
                <span>Lunch</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.totalPresent ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Moon className="h-4 w-4" />
                <span>Dinner</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.totalPresent ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="text-base-content/60 text-sm">Total present</div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.totalPresent ?? 0}</p>
            </div>
          </div>

          <div className="rounded-lg border bg-base-100 p-4">
            <h4 className="mb-2 font-medium text-sm">Dietary (same day)</h4>
            <div className="flex flex-wrap gap-2">
              {(selectedDay.vegans ?? 0) > 0 && <span className="badge badge-success">{selectedDay.vegans} vegan</span>}
              {(selectedDay.vegetarians ?? 0) > 0 && (
                <span className="badge badge-info">{selectedDay.vegetarians} vegetarian</span>
              )}
              {(selectedDay.glutenFree ?? 0) > 0 && (
                <span className="badge badge-warning">{selectedDay.glutenFree} gluten-free</span>
              )}
              {(selectedDay.dairyFree ?? 0) > 0 && (
                <span className="badge badge-ghost">{selectedDay.dairyFree} dairy-free</span>
              )}
              {(selectedDay.nutAllergies ?? 0) > 0 && (
                <span className="badge badge-error">{selectedDay.nutAllergies} nut allergy</span>
              )}
              {(selectedDay.vegans ?? 0) === 0 &&
                (selectedDay.vegetarians ?? 0) === 0 &&
                (selectedDay.glutenFree ?? 0) === 0 &&
                (selectedDay.dairyFree ?? 0) === 0 &&
                (selectedDay.nutAllergies ?? 0) === 0 && (
                  <span className="text-base-content/50 text-sm">No dietary restrictions recorded</span>
                )}
            </div>
          </div>
        </>
      ) : (
        <p className="text-base-content/60 text-sm">No headcount data available.</p>
      )}
    </div>
  );
}
