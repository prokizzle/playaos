"use client";

import { useState } from "react";

import { Calculator, Calendar } from "lucide-react";

interface Ingredient {
  id: string;
  ingredient: string;
  quantity_per_person: number | null;
  unit: string | null;
}

interface MenuItem {
  id: string;
  date: string;
  meal_type: string;
  name: string;
  ingredients: Ingredient[];
}

interface Headcount {
  date_value: string | null;
  total_present: number | null;
}

interface IngredientSummaryProps {
  menuItems: MenuItem[];
  headcounts: Headcount[];
}

export function IngredientSummary({ menuItems, headcounts }: IngredientSummaryProps) {
  const [selectedDate, setSelectedDate] = useState<string | "all">("all");

  // Build headcount map, filtering out null date values
  const headcountMap = new Map(
    headcounts
      .filter((h): h is Headcount & { date_value: string } => h.date_value !== null)
      .map((h) => [h.date_value, h.total_present ?? 0]),
  );

  // Get unique dates from menu items
  const menuDates = [...new Set(menuItems.map((item) => item.date))].sort();

  // Filter menu items by selected date
  const filteredItems = selectedDate === "all" ? menuItems : menuItems.filter((item) => item.date === selectedDate);

  // Aggregate ingredients
  const aggregatedIngredients = new Map<
    string,
    { name: string; total: number; unit: string | null; sources: string[] }
  >();

  filteredItems.forEach((item) => {
    const headcount = headcountMap.get(item.date) ?? 100; // Default to 100 if no headcount

    item.ingredients.forEach((ing) => {
      if (!ing.quantity_per_person) return;

      const key = `${ing.ingredient.toLowerCase()}-${ing.unit?.toLowerCase() ?? ""}`;
      const existing = aggregatedIngredients.get(key);
      const totalQty = ing.quantity_per_person * headcount;

      if (existing) {
        existing.total += totalQty;
        if (!existing.sources.includes(item.name)) {
          existing.sources.push(item.name);
        }
      } else {
        aggregatedIngredients.set(key, {
          name: ing.ingredient,
          total: totalQty,
          unit: ing.unit,
          sources: [item.name],
        });
      }
    });
  });

  // Convert to array and sort
  const sortedIngredients = Array.from(aggregatedIngredients.entries())
    .map(([, value]) => value)
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalHeadcount =
    selectedDate === "all"
      ? Array.from(headcountMap.values()).reduce((sum, count) => sum + count, 0)
      : (headcountMap.get(selectedDate) ?? 0);

  return (
    <div className="space-y-4">
      {/* Date Filter */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-base-content/60" />
          <select
            className="select select-bordered select-sm bg-base-200"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          >
            <option value="all">All Dates</option>
            {menuDates.map((date) => (
              <option key={date} value={date}>
                {new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
              </option>
            ))}
          </select>
        </div>

        <div className="badge badge-ghost">
          <Calculator className="mr-1 h-3 w-3" />
          {totalHeadcount} total servings
        </div>
      </div>

      {/* Ingredient List */}
      {sortedIngredients.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <p>No ingredient quantities defined yet.</p>
            <p className="text-sm">Add ingredients with quantities to menu items to see aggregated totals.</p>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-zebra table">
            <thead>
              <tr>
                <th>Ingredient</th>
                <th>Total Quantity</th>
                <th>Unit</th>
                <th>Used In</th>
              </tr>
            </thead>
            <tbody>
              {sortedIngredients.map((ing) => (
                <tr key={ing.name}>
                  <td className="font-medium capitalize">{ing.name}</td>
                  <td className="font-mono">{ing.total.toFixed(2)}</td>
                  <td className="text-base-content/60">{ing.unit ?? "—"}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {ing.sources.map((source) => (
                        <span key={source} className="badge badge-ghost badge-sm">
                          {source}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Summary Note */}
      <div className="alert alert-info">
        <Calculator className="h-4 w-4" />
        <span className="text-sm">
          Quantities are calculated by multiplying per-person amounts by daily headcount estimates. Default headcount is
          100 if no arrival data exists for a date.
        </span>
      </div>
    </div>
  );
}
