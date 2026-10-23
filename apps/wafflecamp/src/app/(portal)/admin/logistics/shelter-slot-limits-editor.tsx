"use client";

import { type JSX, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import { SHELTER_TYPE_DISPLAY_ORDER, SHELTER_TYPE_LABELS, type ShelterType } from "@/lib/contracts/shelters";
import { stringifyShelterSlotLimits } from "@/lib/settings/shelter-slot-limits";

import type { saveShelterSlotLimits } from "./actions";

interface ShelterSlotLimitsEditorActions {
  saveShelterSlotLimits: typeof saveShelterSlotLimits;
}

interface ShelterSlotLimitsEditorProps {
  initialLimits: Partial<Record<ShelterType, number>>;
  actions: ShelterSlotLimitsEditorActions;
}

function limitsFromEditorState(state: Record<ShelterType, string>): Partial<Record<ShelterType, number>> {
  const limits: Partial<Record<ShelterType, number>> = {};
  for (const t of SHELTER_TYPE_DISPLAY_ORDER) {
    const raw = state[t]?.trim() ?? "";
    if (raw === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) limits[t] = Math.floor(n);
  }
  return limits;
}

export function ShelterSlotLimitsEditor({ initialLimits, actions }: ShelterSlotLimitsEditorProps): JSX.Element {
  const router = useRouter();
  const [values, setValues] = useState<Record<ShelterType, string>>(() => {
    const next = {} as Record<ShelterType, string>;
    for (const t of SHELTER_TYPE_DISPLAY_ORDER) {
      const v = initialLimits[t];
      next[t] = v !== undefined ? String(v) : "";
    }
    return next;
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const dirty = useMemo(() => {
    return stringifyShelterSlotLimits(limitsFromEditorState(values)) !== stringifyShelterSlotLimits(initialLimits);
  }, [initialLimits, values]);

  async function handleSave() {
    setSaving(true);
    setMessage(null);
    for (const t of SHELTER_TYPE_DISPLAY_ORDER) {
      const raw = values[t]?.trim() ?? "";
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        setMessage({ type: "err", text: `Invalid number for ${SHELTER_TYPE_LABELS[t]}` });
        setSaving(false);
        return;
      }
    }
    try {
      const limits = limitsFromEditorState(values);
      const result = await actions.saveShelterSlotLimits(limits);
      if (!result.success) {
        setMessage({ type: "err", text: result.error });
        return;
      }
      router.refresh();
      setMessage({ type: "ok", text: "Limits saved." });
    } catch {
      setMessage({ type: "err", text: "Failed to save limits." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Shelter slot limits (planning)</h2>
        <p className="text-base-content/60 text-sm">
          Optional caps on how many <strong>shelter records</strong> (slots) you want per type this year. Leave blank
          for no limit. The logistics summary below flags types that are over the limit.
        </p>
      </div>
      <div className="card-body space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {SHELTER_TYPE_DISPLAY_ORDER.map((type) => (
            <fieldset key={type} className="fieldset">
              <label className="fieldset-legend" htmlFor={`limit-${type}`}>
                {SHELTER_TYPE_LABELS[type]}
              </label>
              <input
                id={`limit-${type}`}
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                className="input input-bordered w-full min-w-0 bg-base-200 sm:max-w-[12rem]"
                placeholder="No limit"
                value={values[type]}
                onChange={(e) => setValues((prev) => ({ ...prev, [type]: e.target.value }))}
              />
            </fieldset>
          ))}
        </div>
        {message && (
          <div
            role="alert"
            className={message.type === "ok" ? "alert alert-success text-sm" : "alert alert-error text-sm"}
          >
            {message.text}
          </div>
        )}
        <div className="flex justify-end">
          <button type="button" className="btn btn-primary btn-sm" disabled={saving || !dirty} onClick={handleSave}>
            {saving ? <span className="loading loading-spinner loading-xs" /> : "Save limits"}
          </button>
        </div>
      </div>
    </div>
  );
}
