"use client";

import { useState } from "react";

import { Button, Card } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";

import { addIngredient, createMenuItem, deleteMenuItem, removeIngredient } from "../actions";
import { runMenuAction } from "../run-menu-action";

interface Ingredient {
  id: string;
  ingredient: string;
  quantity_per_person: number | null;
  unit: string | null;
  notes: string | null;
}

interface MenuItem {
  id: string;
  date: string;
  meal_type: string;
  name: string;
  description: string | null;
  is_vegan: boolean | null;
  is_vegetarian: boolean | null;
  is_gluten_free: boolean | null;
  prep_notes: string | null;
  station_assignment: string | null;
  lead_assignment: string | null;
  ingredients: Ingredient[];
}

interface DailyNote {
  date: string;
  notes: string | null;
  headcount_estimate: number | null;
}

interface MenuPlanningClientProps {
  menuItems: MenuItem[];
  dailyNotes: Record<string, DailyNote>;
  eventDates: { date: string; title: string }[];
  headcounts: Record<string, number>;
  /** The scope the page rendered (ADR-132), bound into every write. */
  scopeToken: string;
}

const mealTypes = ["breakfast", "lunch", "dinner", "snack"] as const;
const kitchenStations = ["grill", "prep", "dish", "vegetables", "dessert", "drinks", "lead"] as const;

export function MenuPlanningClient({
  menuItems,
  dailyNotes,
  eventDates,
  headcounts,
  scopeToken,
}: MenuPlanningClientProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** The add form's error: the form stays open until the item saves. */
  const [formError, setFormError] = useState<string | null>(null);

  // Group menu items by date
  const itemsByDate = menuItems.reduce(
    (acc, item) => {
      if (!acc[item.date]) acc[item.date] = [];
      acc[item.date].push(item);
      return acc;
    },
    {} as Record<string, MenuItem[]>,
  );

  // Get all dates (event dates + dates with menu items)
  const allDates = new Set([...eventDates.map((d) => d.date), ...Object.keys(itemsByDate)]);
  const sortedDates = [...allDates].sort();

  async function handleCreateItem(formData: FormData) {
    setLoading(true);
    setFormError(null);
    const error = await runMenuAction(() => createMenuItem(scopeToken, formData));
    setLoading(false);
    if (error) {
      setFormError(error);
      return;
    }
    setShowAddForm(false);
  }

  async function _handleDeleteItem(itemId: string) {
    if (!confirm("Remove this menu item?")) return;
    setLoading(true);
    await deleteMenuItem(scopeToken, itemId);
    setLoading(false);
  }

  async function _handleAddIngredient(menuItemId: string, formData: FormData) {
    setLoading(true);
    await addIngredient(scopeToken, menuItemId, formData);
    setLoading(false);
  }

  async function _handleRemoveIngredient(ingredientId: string) {
    setLoading(true);
    await removeIngredient(scopeToken, ingredientId);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Menu Planning</h1>
          <p className="text-base-content/60">Plan meals, ingredients, prep work, and assignments</p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setFormError(null);
            setShowAddForm(!showAddForm);
          }}
        >
          Add Menu Item
        </Button>
      </div>

      {/* Add Form */}
      {showAddForm && (
        <Card className="bg-base-200" headerVariant="uniform" title="New Menu Item">
          <form
            // onSubmit, not a form action: a returning action resets the fields, which would drop the
            // draft of a refused write (#2394 review).
            onSubmit={async (event) => {
              event.preventDefault();
              await handleCreateItem(new FormData(event.currentTarget));
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 md:grid-cols-3">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="menu-date">
                  Date
                </label>
                <input
                  id="menu-date"
                  type="date"
                  name="date"
                  required
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="menu-meal-type">
                  Meal
                </label>
                <select
                  id="menu-meal-type"
                  name="meal_type"
                  className="select select-bordered w-full bg-base-200"
                  required
                >
                  {mealTypes.map((type) => (
                    <option key={type} value={type}>
                      {type.charAt(0).toUpperCase() + type.slice(1)}
                    </option>
                  ))}
                </select>
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="menu-station">
                  Station
                </label>
                <select
                  id="menu-station"
                  name="station_assignment"
                  className="select select-bordered w-full bg-base-200"
                >
                  <option value="">Not assigned</option>
                  {kitchenStations.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="menu-name">
                Dish Name
              </label>
              <input
                id="menu-name"
                name="name"
                placeholder="e.g., Tacos"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="menu-description">
                Description
              </label>
              <textarea
                id="menu-description"
                name="description"
                placeholder="Brief description..."
                rows={2}
                className="textarea textarea-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="prep-notes">
                Prep Notes
              </label>
              <textarea
                id="prep-notes"
                name="prep_notes"
                placeholder="Prep instructions, timing, etc."
                rows={2}
                className="textarea textarea-bordered w-full bg-base-200"
              />
            </fieldset>

            {formError && (
              <div role="alert" className="alert alert-error text-sm">
                <span>{formError}</span>
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="primary" type="submit" loading={loading}>
                Add Item
              </Button>
              <Button variant="outline" onClick={() => setShowAddForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Day-by-Day View */}
      {sortedDates.length === 0 ? (
        <Card className="bg-base-200" bodyClassName="text-center text-base-content/60">
          <p>No menu items or event dates found.</p>
        </Card>
      ) : (
        <div className="space-y-8">
          {sortedDates.map((date) => {
            const dayItems = itemsByDate[date] || [];
            const note = dailyNotes[date];
            const headcount = headcounts[date];
            const event = eventDates.find((e) => e.date === date);
            const dateObj = parseISO(date);

            return (
              <Card key={date} noPadding className="p-4">
                {/* Day Header */}
                <div className="mb-4 flex items-center justify-between border-b pb-3">
                  <div>
                    <h2 className="font-bold text-xl">
                      {format(dateObj, "EEEE, MMMM d")}
                      {event && <span className="badge badge-primary ml-2">{event.title}</span>}
                    </h2>
                    {headcount && <p className="text-base-content/60 text-sm">Expected: {headcount} people</p>}
                  </div>
                  {dayItems.length > 0 && (
                    <div className="flex gap-1">
                      {dayItems.filter((i) => i.is_vegan).length > 0 && (
                        <span className="badge badge-success badge-sm">Vegan</span>
                      )}
                      {dayItems.filter((i) => i.is_vegetarian).length > 0 && (
                        <span className="badge badge-info badge-sm">Vegetarian</span>
                      )}
                      {dayItems.filter((i) => i.is_gluten_free).length > 0 && (
                        <span className="badge badge-warning badge-sm">GF</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Meals Grid */}
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                  {mealTypes.map((mealType) => {
                    const mealItem = dayItems.find((i) => i.meal_type === mealType);
                    const isSelected = selectedDate === `${date}-${mealType}`;

                    if (!mealItem) {
                      return (
                        <button
                          key={mealType}
                          type="button"
                          className="min-h-[120px] cursor-pointer rounded border border-base-300 border-dashed p-3 text-left text-base-content/40 hover:border-primary hover:bg-base-50"
                          onClick={() => setSelectedDate(`${date}-${mealType}`)}
                        >
                          <span className="block font-medium uppercase">{mealType}</span>
                          <span className="text-sm">Click to add</span>
                        </button>
                      );
                    }

                    return (
                      <div
                        key={mealItem.id}
                        className={`rounded border bg-base-50 p-3 ${isSelected ? "ring-2 ring-primary" : ""}`}
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-medium uppercase">{mealType}</span>
                          {mealItem.station_assignment && (
                            <span className="badge badge-ghost badge-sm">{mealItem.station_assignment}</span>
                          )}
                        </div>
                        <h3 className="font-semibold">{mealItem.name}</h3>
                        {mealItem.description && (
                          <p className="mt-1 text-base-content/60 text-sm">{mealItem.description}</p>
                        )}

                        {mealItem.ingredients.length > 0 && (
                          <div className="mt-3 border-t pt-2">
                            <p className="mb-1 font-medium text-base-content/60 text-xs uppercase">Ingredients</p>
                            <ul className="space-y-0.5">
                              {mealItem.ingredients.slice(0, 5).map((ing) => (
                                <li key={ing.id} className="flex items-center justify-between text-sm">
                                  <span>{ing.ingredient}</span>
                                  {ing.quantity_per_person && (
                                    <span className="text-base-content/60">
                                      {ing.quantity_per_person} {ing.unit}
                                    </span>
                                  )}
                                </li>
                              ))}
                              {mealItem.ingredients.length > 5 && (
                                <li className="text-base-content/60 text-xs">
                                  +{mealItem.ingredients.length - 5} more
                                </li>
                              )}
                            </ul>
                          </div>
                        )}

                        {mealItem.prep_notes && (
                          <div className="mt-2 rounded bg-base-200 p-2 text-xs">
                            <span className="font-medium">Prep:</span> {mealItem.prep_notes}
                          </div>
                        )}

                        <div className="mt-2 flex gap-1">
                          {mealItem.is_vegan && <span className="badge badge-success badge-sm">V</span>}
                          {mealItem.is_vegetarian && <span className="badge badge-info badge-sm">VG</span>}
                          {mealItem.is_gluten_free && <span className="badge badge-warning badge-sm">GF</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Daily Notes */}
                {note?.notes && (
                  <div className="mt-4 rounded bg-base-200 p-3">
                    <p className="text-sm">
                      <span className="font-medium">Notes:</span> {note.notes}
                    </p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
