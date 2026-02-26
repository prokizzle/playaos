"use client";

import { useMemo, useState } from "react";

import { Moon, Sun, Sunrise } from "lucide-react";

export interface DailyHeadcountRow {
  date_value: string | null;
  total_present: number | null;
  vegans: number | null;
  vegetarians: number | null;
  gluten_free: number | null;
  dairy_free: number | null;
  nut_allergies: number | null;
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
    () => [...days].filter((d) => d.date_value).sort((a, b) => (a.date_value ?? "").localeCompare(b.date_value ?? "")),
    [days],
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(sortedDays[0]?.date_value ?? null);

  const selectedDay = useMemo(
    () => sortedDays.find((d) => d.date_value === selectedDate) ?? null,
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
          className="select select-bordered w-full max-w-xs"
          value={selectedDate ?? ""}
          onChange={(e) => setSelectedDate(e.target.value || null)}
        >
          {sortedDays.map((d) => (
            <option key={d.date_value} value={d.date_value ?? ""}>
              {formatDate(d.date_value ?? "")}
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
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.total_present ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sun className="h-4 w-4" />
                <span>Lunch</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.total_present ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Moon className="h-4 w-4" />
                <span>Dinner</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.total_present ?? 0}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="text-base-content/60 text-sm">Total present</div>
              <p className="mt-1 font-mono font-semibold text-2xl">{selectedDay.total_present ?? 0}</p>
            </div>
          </div>

          <div className="rounded-lg border bg-base-100 p-4">
            <h4 className="mb-2 font-medium text-sm">Dietary (same day)</h4>
            <div className="flex flex-wrap gap-2">
              {(selectedDay.vegans ?? 0) > 0 && <span className="badge badge-success">{selectedDay.vegans} vegan</span>}
              {(selectedDay.vegetarians ?? 0) > 0 && (
                <span className="badge badge-info">{selectedDay.vegetarians} vegetarian</span>
              )}
              {(selectedDay.gluten_free ?? 0) > 0 && (
                <span className="badge badge-warning">{selectedDay.gluten_free} gluten-free</span>
              )}
              {(selectedDay.dairy_free ?? 0) > 0 && (
                <span className="badge badge-ghost">{selectedDay.dairy_free} dairy-free</span>
              )}
              {(selectedDay.nut_allergies ?? 0) > 0 && (
                <span className="badge badge-error">{selectedDay.nut_allergies} nut allergy</span>
              )}
              {(selectedDay.vegans ?? 0) === 0 &&
                (selectedDay.vegetarians ?? 0) === 0 &&
                (selectedDay.gluten_free ?? 0) === 0 &&
                (selectedDay.dairy_free ?? 0) === 0 &&
                (selectedDay.nut_allergies ?? 0) === 0 && (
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
