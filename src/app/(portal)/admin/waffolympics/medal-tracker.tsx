"use client";

import { useState } from "react";

import { Package } from "lucide-react";

import { updateMedals } from "./actions";

interface MedalInventory {
  id: string;
  medal_type: string;
  quantity_ordered: number | null;
  notes: string | null;
}

interface MedalTrackerProps {
  medals: MedalInventory[];
}

const medalTypes = [
  { type: "gold", label: "Gold", icon: "G", color: "text-yellow-500" },
  { type: "silver", label: "Silver", icon: "S", color: "text-gray-400" },
  { type: "bronze", label: "Bronze", icon: "B", color: "text-amber-700" },
] as const;

export function MedalTracker({ medals }: MedalTrackerProps) {
  const [loading, setLoading] = useState(false);
  const [editingType, setEditingType] = useState<string | null>(null);

  // Build medal map
  const medalMap = new Map(medals.map((m) => [m.medal_type, m]));

  async function handleUpdateMedals(medalType: string, formData: FormData) {
    setLoading(true);
    await updateMedals(medalType, formData);
    setLoading(false);
    setEditingType(null);
  }

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {medalTypes.map(({ type, label, icon, color }) => {
        const medal = medalMap.get(type);
        const ordered = medal?.quantity_ordered ?? 0;
        const isEditing = editingType === type;

        return (
          <div key={type} className="card border bg-base-100">
            <div className="card-body">
              <div className="flex items-center gap-2">
                <span className="text-3xl">{icon}</span>
                <div>
                  <h3 className={`font-bold ${color}`}>{label}</h3>
                  <p className="text-base-content/60 text-sm">Medals</p>
                </div>
              </div>

              {isEditing ? (
                <form action={(formData) => handleUpdateMedals(type, formData)} className="mt-4 space-y-3">
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-xs" htmlFor={`medal-${type}-ordered`}>
                      Quantity Ordered
                    </label>
                    <input
                      id={`medal-${type}-ordered`}
                      type="number"
                      name="quantity_ordered"
                      defaultValue={ordered}
                      className="input input-bordered input-sm w-full"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-xs" htmlFor={`medal-${type}-notes`}>
                      Notes
                    </label>
                    <textarea
                      id={`medal-${type}-notes`}
                      name="notes"
                      defaultValue={medal?.notes ?? ""}
                      rows={2}
                      className="textarea textarea-bordered textarea-sm w-full"
                    />
                  </fieldset>
                  <div className="flex gap-2">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
                      {loading ? "Saving..." : "Save"}
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingType(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="mt-4 text-center">
                    <div className="flex items-center justify-center gap-1 text-base-content/60">
                      <Package className="h-3 w-3" />
                      <span className="text-xs">Ordered</span>
                    </div>
                    <p className="font-bold text-xl">{ordered}</p>
                  </div>

                  {medal?.notes && <p className="mt-3 border-t pt-3 text-base-content/60 text-sm">{medal.notes}</p>}

                  <button
                    type="button"
                    className="btn btn-outline btn-sm mt-4 w-full"
                    onClick={() => setEditingType(type)}
                  >
                    Update Order
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
