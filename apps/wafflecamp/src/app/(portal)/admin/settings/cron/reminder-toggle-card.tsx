"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { ReminderType } from "@/lib/settings/reminder-settings";

interface ReminderToggleCardProps {
  type: ReminderType;
  label: string;
  description: string;
  enabled: boolean;
  actions: {
    updateSetting: (type: ReminderType, enabled: boolean) => Promise<{ success: boolean; error?: string }>;
  };
}

export function ReminderToggleCard({ type, label, description, enabled, actions }: ReminderToggleCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [optimisticEnabled, setOptimisticEnabled] = useState(enabled);

  const handleChange = (checked: boolean) => {
    setError(null);
    setOptimisticEnabled(checked);
    startTransition(async () => {
      try {
        const result = await actions.updateSetting(type, checked);
        if (result.success) {
          router.refresh();
        } else {
          setOptimisticEnabled(enabled);
          setError(result.error ?? "Failed to update setting");
        }
      } catch (err) {
        setOptimisticEnabled(enabled);
        setError(err instanceof Error ? err.message : "Failed to update setting");
      }
    });
  };

  return (
    <div className="card bg-base-200">
      <div className="card-body">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-medium text-sm">{label}</h3>
            <p className="text-base-content/70 text-xs">{description}</p>
          </div>
          <label className="label flex-shrink-0 cursor-pointer gap-2">
            {isPending && <span className="loading loading-spinner loading-xs" />}
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={optimisticEnabled}
              onChange={(e) => handleChange(e.target.checked)}
              disabled={isPending}
              aria-label={`${label} toggle`}
            />
          </label>
        </div>
        {error && (
          <div role="alert" className="alert alert-error mt-1 py-1 text-xs">
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
