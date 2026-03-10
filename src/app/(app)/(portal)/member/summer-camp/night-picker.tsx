"use client";

interface NightPickerProps {
  availableNights: string[];
  selectedNights: string[];
  onToggle: (night: string) => void;
  disabled?: boolean;
}

export function NightPicker({ availableNights, selectedNights, onToggle, disabled }: NightPickerProps) {
  if (availableNights.length === 0) return null;

  return (
    <fieldset className="fieldset">
      <legend className="fieldset-legend">Which nights are you staying?</legend>
      <div className="flex flex-wrap gap-2">
        {availableNights.map((night) => {
          const isSelected = selectedNights.includes(night);
          const label = new Date(`${night}T12:00:00`).toLocaleDateString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
          });

          return (
            <button
              key={night}
              type="button"
              disabled={disabled}
              onClick={() => onToggle(night)}
              className={`btn btn-sm ${isSelected ? "btn-primary" : "btn-outline"}`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-base-content/50 text-xs">Select the nights you'll be sleeping at the Airbnb.</p>
    </fieldset>
  );
}
