"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Leaf, Plus, Trash2, Wheat } from "lucide-react";

import { addIngredient, createMenuItem, deleteMenuItem, removeIngredient } from "./actions";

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
}

const mealTypes = ["breakfast", "lunch", "dinner", "snack"] as const;

export function MenuBuilder({ menuItems }: MenuBuilderProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
    await createMenuItem(formData);
    setLoading(false);
    setShowAddForm(false);
  }

  async function handleDeleteItem(itemId: string) {
    if (!confirm("Remove this menu item?")) return;
    setLoading(true);
    await deleteMenuItem(itemId);
    setLoading(false);
  }

  async function handleAddIngredient(menuItemId: string, formData: FormData) {
    setLoading(true);
    await addIngredient(menuItemId, formData);
    setLoading(false);
  }

  async function handleRemoveIngredient(ingredientId: string) {
    setLoading(true);
    await removeIngredient(ingredientId);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      {/* Add New Item Button */}
      <Button variant="primary" className="gap-2" onClick={() => setShowAddForm(!showAddForm)}>
        <Plus className="h-4 w-4" />
        Add Menu Item
      </Button>

      {/* Add Form */}
      {showAddForm && (
        <div className="card bg-base-200">
          <div className="card-body">
            <h3 className="card-title">New Menu Item</h3>
            <form action={handleCreateItem} className="space-y-4">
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

              <div className="flex gap-2">
                <Button variant="primary" type="submit" loading={loading}>
                  {loading ? "Adding..." : "Add Item"}
                </Button>
                <Button variant="outline" onClick={() => setShowAddForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Menu Items by Date */}
      {Object.keys(itemsByDate).length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <p>No menu items yet.</p>
            <p className="text-sm">Add items to start building your menu.</p>
          </div>
        </div>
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
                    // biome-ignore lint/a11y/useSemanticElements: Card with nested interactive elements requires div wrapper
                    <div
                      key={item.id}
                      className={`card cursor-pointer border bg-base-100 transition-all ${
                        selectedItem === item.id ? "ring-2 ring-primary" : ""
                      }`}
                      onClick={() => setSelectedItem(selectedItem === item.id ? null : item.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          setSelectedItem(selectedItem === item.id ? null : item.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="card-body p-4">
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
                              action={(formData) => handleAddIngredient(item.id, formData)}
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
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          ))
      )}
    </div>
  );
}
