"use client";

import { useState, useTransition } from "react";

import type { DuesSectionFlags } from "@playa-os/portal-data/contracts/dues-perks";
import { Button } from "@playaos/ui-kit";

interface SectionsEditorProps {
  initialFlags: DuesSectionFlags;
  saveAction: (flags: DuesSectionFlags) => Promise<{ success: boolean; error?: string }>;
}

const SECTION_LABELS: { key: keyof DuesSectionFlags; label: string; description: string }[] = [
  {
    key: "financialAssistance",
    label: "Financial assistance",
    description: "The “Need Financial Assistance?” scholarship/contact blurb.",
  },
  { key: "rvNote", label: "RV note", description: "The “Have an RV?” card (only shows for members with an RV)." },
  { key: "partnerNote", label: "Partner note", description: "The “Paying for Your Partner?” checkout instructions." },
  { key: "checkoutHelp", label: "Checkout help", description: "The collapsible Givebutter checkout-help steps." },
];

export function SectionsEditor({ initialFlags, saveAction }: SectionsEditorProps) {
  const [flags, setFlags] = useState<DuesSectionFlags>(initialFlags);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const toggle = (key: keyof DuesSectionFlags) => {
    setSaved(false);
    setFlags((f) => ({ ...f, [key]: !f[key] }));
  };

  const onSave = () => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await saveAction(flags);
      if (res.success) setSaved(true);
      else setError(res.error ?? "Failed to save");
    });
  };

  return (
    <div className="space-y-4">
      {SECTION_LABELS.map(({ key, label, description }) => (
        <label key={key} className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            className="checkbox checkbox-primary mt-1"
            checked={flags[key]}
            onChange={() => toggle(key)}
            disabled={isPending}
            aria-label={label}
          />
          <span>
            <span className="font-medium">{label}</span>
            <span className="block text-base-content/60 text-sm">{description}</span>
          </span>
        </label>
      ))}

      <div className="flex justify-end">
        <Button variant="primary" type="button" onClick={onSave} loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {saved && !error && (
        <div className="alert alert-success" role="status">
          <span>Section settings saved.</span>
        </div>
      )}
    </div>
  );
}
