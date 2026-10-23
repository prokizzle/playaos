"use client";

import { useEffect, useState } from "react";

import { Package } from "lucide-react";

import type { PackingCategory } from "./types";

interface PackingChecklistProps {
  packingList: PackingCategory[];
  eventId: string;
}

export function PackingChecklist({ packingList, eventId }: PackingChecklistProps) {
  const storageKey = `summer-camp-packing-${eventId}`;
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      setChecked(JSON.parse(saved));
    }
  }, [storageKey]);

  function toggle(key: string) {
    setChecked((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  }

  if (!packingList || packingList.length === 0) return null;

  const totalItems = packingList.reduce((sum, cat) => sum + cat.items.length, 0);
  const checkedCount = Object.values(checked).filter(Boolean).length;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title flex items-center gap-2">
            <Package className="h-5 w-5" />
            What to Bring
          </h2>
          <span className="text-base-content/50 text-sm">
            {checkedCount}/{totalItems} packed
          </span>
        </div>

        {/* Progress bar */}
        <progress className="progress progress-success w-full" value={checkedCount} max={totalItems} />

        <div className="mt-2 space-y-4">
          {packingList.map((category) => (
            <div key={category.category}>
              <h3 className="mb-2 font-medium text-base-content/60 text-sm uppercase tracking-wide">
                {category.category}
              </h3>
              <div className="space-y-1">
                {category.items.map((item) => {
                  const key = `${category.category}:${item}`;
                  return (
                    <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        checked={checked[key] ?? false}
                        onChange={() => toggle(key)}
                      />
                      <span className={checked[key] ? "text-base-content/40 line-through" : ""}>{item}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
