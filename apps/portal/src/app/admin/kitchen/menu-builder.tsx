"use client";

import { useState } from "react";

import { Button, Card } from "@playaos/ui-kit";
import { Leaf, Plus, Trash2, Wheat } from "lucide-react";

import { addIngredient, createMenuItem, deleteMenuItem, removeIngredient } from "./actions";
import { runMenuAction } from "./run-menu-action";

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
  ingredients: Ingredient[];
}

interface MenuBuilderProps {
  menuItems: MenuItem[];
  /** The scope the page rendered (ADR-132), bound into every write. */
  scopeToken: string;
}

const mealTypes = ["breakfast", "lunch", "dinner", "snack"] as const;

export function MenuBuilder({ menuItems, scopeToken }: MenuBuilderProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** The add form's error: the form stays open until the item saves. */
  const [formError, setFormError] = useState<string | null>(null);
  /** An error from deleting an item or changing its ingredients. */
  const [actionError, setActionError] = useState<string | null>(null);

  // Group menu items by date
  const itemsByDate = menuItems.reduce(
    (acc, item) => {
      if (!acc[item.date]) acc[item.date] = [];
      acc[item.date].push(item);
      return acc;
    },
    {} as Record<string, MenuItem[]>,
  );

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

  /** Runs an item or ingredient change, showing its error above the menu. Returns that error. */
  async function runItemAction(action: () => ReturnType<typeof deleteMenuItem>): Promise<string | null> {
    setLoading(true);
    setActionError(null);
    const error = await runMenuAction(action);
    setActionError(error);
    setLoading(false);
    return error;
  }

  async function handleDeleteItem(itemId: string) {
    if (!confirm("Remove this menu item?")) return;
    await runItemAction(() => deleteMenuItem(scopeToken, itemId));
  }

  async function handleAddIngredient(menuItemId: string, formData: FormData) {
    return runItemAction(() => addIngredient(scopeToken, menuItemId, formData));
  }

  async function handleRemoveIngredient(ingredientId: string) {
    await runItemAction(() => removeIngredient(scopeToken, ingredientId));
  }

  return (
    <div className="space-y-6">
      {/* Add New Item Button */}
      {actionError && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{actionError}</span>
        </div>
      )}

      <Button
        variant="primary"
        className="gap-2"
        onClick={() => {
          setFormError(null);
          setShowAddForm(!showAddForm);
        }}
      >
        <Plus className="h-4 w-4" />
        Add Menu Item
      </Button>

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
            <div className="grid gap-4 md:grid-cols-2">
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
                  Meal Type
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
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="menu-name">
                Name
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

            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="is_vegan" value="true" className="checkbox checkbox-sm" />
                <Leaf className="h-4 w-4 text-success" />
                Vegan
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="is_vegetarian" value="true" className="checkbox checkbox-sm" />
                <Leaf className="h-4 w-4 text-info" />
                Vegetarian
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="is_gluten_free" value="true" className="checkbox checkbox-sm" />
                <Wheat className="h-4 w-4 text-warning" />
                Gluten-Free
              </label>
            </div>

            {formError && (
              <div role="alert" className="alert alert-error text-sm">
                <span>{formError}</span>
              </div>
            )}

            <div className="flex gap-2">
              <Button variant="primary" type="submit" loading={loading}>
                {loading ? "Adding..." : "Add Item"}
              </Button>
              <Button variant="outline" onClick={() => setShowAddForm(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Menu Items by Date */}
      {Object.keys(itemsByDate).length === 0 ? (
        <Card className="bg-base-200" bodyClassName="text-center text-base-content/60">
          <p>No menu items yet.</p>
          <p className="text-sm">Add items to start building your menu.</p>
        </Card>
      ) : (
        Object.entries(itemsByDate)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, items]) => (
            <div key={date} className="space-y-2">
              <h3 className="font-semibold text-base-content/60 text-sm uppercase tracking-wide">
                {new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
              </h3>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                {items
                  .sort(
                    (a, b) =>
                      mealTypes.indexOf(a.meal_type as (typeof mealTypes)[number]) -
                      mealTypes.indexOf(b.meal_type as (typeof mealTypes)[number]),
                  )
                  .map((item) => (
                    <Card
                      key={item.id}
                      className={`cursor-pointer border transition-all ${
                        selectedItem === item.id ? "ring-2 ring-primary" : ""
                      }`}
                      bodyClassName="p-4"
                      onClick={() => setSelectedItem(selectedItem === item.id ? null : item.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          setSelectedItem(selectedItem === item.id ? null : item.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="badge badge-ghost badge-sm mb-1">{item.meal_type}</span>
                          <h4 className="font-medium">{item.name}</h4>
                        </div>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-error"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteItem(item.id);
                          }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>

                      {item.description && <p className="text-base-content/60 text-sm">{item.description}</p>}

                      <div className="mt-1 flex gap-1">
                        {item.is_vegan && <span className="badge badge-success badge-sm">V</span>}
                        {item.is_vegetarian && <span className="badge badge-info badge-sm">VG</span>}
                        {item.is_gluten_free && <span className="badge badge-warning badge-sm">GF</span>}
                      </div>

                      {/* Ingredients (shown when selected) */}
                      {selectedItem === item.id && (
                        <div className="mt-3 space-y-2 border-t pt-3">
                          <p className="font-medium text-xs uppercase tracking-wide">Ingredients</p>
                          {item.ingredients.length > 0 ? (
                            <ul className="space-y-1">
                              {item.ingredients.map((ing) => (
                                <li key={ing.id} className="flex items-center justify-between text-sm">
                                  <span>
                                    {ing.ingredient}
                                    {ing.quantity_per_person && (
                                      <span className="text-base-content/60">
                                        {" "}
                                        ({ing.quantity_per_person} {ing.unit}/person)
                                      </span>
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveIngredient(ing.id);
                                    }}
                                    className="text-error hover:text-error/80"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-base-content/60 text-sm">No ingredients added</p>
                          )}

                          {/* Add Ingredient Form */}
                          <form
                            onSubmit={async (event) => {
                              event.preventDefault();
                              const form = event.currentTarget;
                              // Clear only a saved ingredient; a refused one stays to fix and retry.
                              if (!(await handleAddIngredient(item.id, new FormData(form)))) form.reset();
                            }}
                            className="mt-2 flex gap-2"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            <input
                              name="ingredient"
                              placeholder="Ingredient"
                              aria-label="Ingredient name"
                              className="input input-bordered input-sm flex-1 bg-base-200"
                              required
                            />
                            <input
                              name="quantity_per_person"
                              type="number"
                              step="0.01"
                              placeholder="Qty"
                              aria-label="Quantity per person"
                              className="input input-bordered input-sm w-16 bg-base-200"
                            />
                            <input
                              name="unit"
                              placeholder="Unit"
                              aria-label="Unit of measurement"
                              className="input input-bordered input-sm w-16 bg-base-200"
                            />
                            <Button
                              variant="primary"
                              size="sm"
                              type="submit"
                              loading={loading}
                              aria-label="Add ingredient"
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </form>
                        </div>
                      )}
                    </Card>
                  ))}
              </div>
            </div>
          ))
      )}
    </div>
  );
}
