"use client";

import { DUES_PERK_ICON_NAMES, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";

import { DuesPerkIcon } from "@/components/payments/dues-perk-icons";

interface PerkRowProps {
  perk: DuesPerk;
  index: number;
  total: number;
  disabled: boolean;
  onChange: (patch: Partial<DuesPerk>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}

export function PerkRow({ perk, index, total, disabled, onChange, onMove, onRemove }: PerkRowProps) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-base-300 bg-base-100 p-3">
      <div className="text-primary">
        <DuesPerkIcon name={perk.icon} />
      </div>
      <select
        aria-label={`Icon for perk ${index + 1}`}
        className="select select-bordered select-sm bg-base-200"
        value={perk.icon}
        onChange={(e) => onChange({ icon: e.target.value })}
        disabled={disabled}
      >
        {DUES_PERK_ICON_NAMES.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <input
        type="text"
        aria-label={`Label for perk ${index + 1}`}
        className="input input-bordered input-sm w-full bg-base-200"
        value={perk.label}
        onChange={(e) => onChange({ label: e.target.value })}
        maxLength={60}
        disabled={disabled}
        placeholder="e.g. Heated Showers"
      />
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square"
        onClick={() => onMove(-1)}
        disabled={disabled || index === 0}
        aria-label={`Move perk ${index + 1} up`}
      >
        <ArrowUp className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square"
        onClick={() => onMove(1)}
        disabled={disabled || index === total - 1}
        aria-label={`Move perk ${index + 1} down`}
      >
        <ArrowDown className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square text-error"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`Remove perk ${index + 1}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
