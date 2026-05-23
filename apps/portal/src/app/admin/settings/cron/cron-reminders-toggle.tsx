"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

interface CronRemindersToggleActions {
  updateEnabled: (enabled: boolean) => Promise<{ success: boolean; error?: string }>;
}

interface CronRemindersToggleProps {
  enabled: boolean;
  actions: CronRemindersToggleActions;
}

export function CronRemindersToggle({ enabled, actions }: CronRemindersToggleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleChange = (checked: boolean) => {
    setError(null);
    startTransition(async () => {
      const result = await actions.updateEnabled(checked);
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
          aria-label="Cron reminders enabled"
        />
        <span className="label-text">
          {enabled ? "Reminder emails are on (cron will send them)." : "Reminder emails are paused."}
        </span>
        {isPending && <span className="loading loading-spinner loading-sm" />}
      </label>
    </div>
  );
}
