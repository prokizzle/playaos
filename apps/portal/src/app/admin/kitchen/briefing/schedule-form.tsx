"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button, Field, Input } from "@playaos/ui-kit";

interface KitchenBriefingScheduleActions {
  updateSetting: (input: {
    enabled: boolean;
    recipientEmail: string | null;
  }) => Promise<{ success: boolean; error?: string }>;
}

interface KitchenBriefingScheduleFormProps {
  enabled: boolean;
  recipientEmail: string | null;
  actions: KitchenBriefingScheduleActions;
}

export function KitchenBriefingScheduleForm({
  enabled: initialEnabled,
  recipientEmail: initialRecipient,
  actions,
}: KitchenBriefingScheduleFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [recipientEmail, setRecipientEmail] = useState(initialRecipient ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSave = () => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await actions.updateSetting({
        enabled,
        recipientEmail: recipientEmail.trim() ? recipientEmail.trim() : null,
      });
      if (result.success) {
        setSaved(true);
        router.refresh();
      } else {
        setError(result.error ?? "Failed to save setting");
      }
    });
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {saved && !error && (
        <div role="status" className="alert alert-success text-sm">
          <span>Schedule settings saved.</span>
        </div>
      )}

      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          disabled={isPending}
          aria-label="Scheduled kitchen briefing enabled"
        />
        <span className="label-text">
          <span className="font-medium">Daily scheduled briefing</span>
          <span className="ml-2 text-base-content/60">
            {enabled
              ? "On — ready once the kitchen-briefing job is armed (ships unarmed in this release)."
              : "Off — the scheduled job will skip this camp after arming."}
          </span>
        </span>
      </label>

      <Field htmlFor="kitchen-briefing-recipient" label="Recipient email (optional)">
        <Input
          id="kitchen-briefing-recipient"
          type="email"
          value={recipientEmail}
          onChange={(e) => setRecipientEmail(e.target.value)}
          disabled={isPending}
          placeholder="Leave blank to email all admins"
          autoComplete="email"
        />
      </Field>
      <p className="text-base-content/60 text-sm">
        Replaces the old env kitchen-lead address. Blank means every admin and super admin in this camp.
      </p>

      <Button type="button" onClick={handleSave} disabled={isPending}>
        {isPending ? "Saving…" : "Save schedule settings"}
      </Button>
    </div>
  );
}
