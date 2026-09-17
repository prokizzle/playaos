"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

interface ReminderTypeToggleActions {
  updateEnabled: (type: string, enabled: boolean) => Promise<{ success: boolean; error?: string }>;
}

interface ReminderTypeToggleProps {
  type: string;
  label: string;
  enabled: boolean;
  actions: ReminderTypeToggleActions;
}

export function ReminderTypeToggle({ type, label, enabled, actions }: ReminderTypeToggleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleChange = (checked: boolean) => {
    setError(null);
    startTransition(async () => {
      const result = await actions.updateEnabled(type, checked);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update setting");
      }
    });
  };

  return (
    <div className="space-y-2">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={enabled}
          onChange={(e) => handleChange(e.target.checked)}
          disabled={isPending}
          aria-label={`${label} reminders`}
        />
        <span className="label-text">
          <span className="font-medium">{label}</span>
          <span className="ml-2 text-base-content/60">
            {enabled ? "On — eligible members get one email per week." : "Off"}
          </span>
        </span>
        {isPending && <span className="loading loading-spinner loading-sm" />}
      </label>
    </div>
  );
}
