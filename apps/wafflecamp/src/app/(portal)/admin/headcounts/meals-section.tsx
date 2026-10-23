"use client";

import { useMemo, useState } from "react";

import { Moon, Sun, Sunrise } from "lucide-react";

export interface DailyHeadcountRow {
  date_value: string | null;
  total_present: number | null;
  projected_present: number | null;
  vegans: number | null;
  vegetarians: number | null;
  gluten_free: number | null;
  dairy_free: number | null;
  nut_allergies: number | null;
  shellfish_allergies: number | null;
  egg_allergies: number | null;
  wheat_allergies: number | null;
  other_restrictions: number | null;
}

interface MealsSectionProps {
  days: DailyHeadcountRow[];
}

/**
 * One badge per non-zero dietary bucket the view publishes.
 *
 * Driven off a list rather than a run of hand-written conditionals so that adding a
 * column to daily_headcount cannot leave a bucket silently unrendered — which is how
 * shellfish, egg, wheat and free-text restrictions went missing from this panel.
 */
function dietaryBadges(day: DailyHeadcountRow) {
  const buckets = [
    { key: "vegans", label: "vegan", className: "badge badge-success", count: day.vegans },
    { key: "vegetarians", label: "vegetarian", className: "badge badge-info", count: day.vegetarians },
    { key: "gluten_free", label: "gluten-free", className: "badge badge-warning", count: day.gluten_free },
    { key: "dairy_free", label: "dairy-free", className: "badge badge-ghost", count: day.dairy_free },
    { key: "nut_allergies", label: "nut allergy", className: "badge badge-error", count: day.nut_allergies },
    { key: "shellfish", label: "shellfish", className: "badge badge-error", count: day.shellfish_allergies },
    { key: "egg_allergies", label: "egg allergy", className: "badge badge-warning", count: day.egg_allergies },
    { key: "wheat_allergies", label: "wheat allergy", className: "badge badge-warning", count: day.wheat_allergies },
    { key: "other", label: "other (see roster)", className: "badge badge-outline", count: day.other_restrictions },
  ];

  return buckets.filter((b): b is typeof b & { count: number } => (b.count ?? 0) > 0);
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

  // Plates, not confirmed bodies. The dietary badges below are scaled to
  // projected_present, so counting meals off total_present would let "3 vegan" sit under
  // a breakfast count of 2 — and would cook for fewer people than we expect to feed.
  const plates = selectedDay?.projected_present ?? selectedDay?.total_present ?? 0;
  const confirmed = selectedDay?.total_present ?? 0;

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
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Sun className="h-4 w-4" />
                <span>Lunch</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="flex items-center gap-2 text-base-content/60 text-sm">
                <Moon className="h-4 w-4" />
                <span>Dinner</span>
              </div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
            </div>
            <div className="rounded-lg border bg-base-100 p-4">
              <div className="text-base-content/60 text-sm">Planned</div>
              <p className="mt-1 font-mono font-semibold text-2xl">{plates}</p>
              <p className="text-base-content/60 text-xs">{confirmed} confirmed</p>
            </div>
          </div>

          <div className="rounded-lg border bg-base-100 p-4">
            <h4 className="mb-2 font-medium text-sm">Dietary (same day)</h4>
            <div className="flex flex-wrap gap-2">
              {dietaryBadges(selectedDay).map(({ key, label, className, count }) => (
                <span key={key} className={className}>
                  {count} {label}
                </span>
              ))}
              {dietaryBadges(selectedDay).length === 0 && (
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
