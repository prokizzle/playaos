"use client";

import { useEffect, useMemo, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { getDuesTierKey, resolveWidgetId, type WidgetConfig } from "@playa-os/portal-data/contracts";

import { type CommitmentDef, CommitmentsForm } from "@/components/commitments/commitments-form";
import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { RichText } from "@/components/richtext-html";
import type { DuesTier, DuesTierInfo } from "@/lib/content";

import { saveDuesTier } from "./actions";

interface PayDuesClientProps {
  initialTier: DuesTier | null;
  widgets: WidgetConfig[];
  tiers: DuesTierInfo[];
  /** Tier id → blocking reasons. Tiers not in the map are eligible. T4 wires
   *  this into <DuesTierSelector>; this slice only passes it through. */
  blockedTiers: Record<string, { reasons: string[] }>;
  commitments: CommitmentDef[];
  commitmentValues: Record<string, number | boolean>;
  saveCommitmentsAction: (values: Record<string, number | boolean>) => Promise<{ success: boolean; error?: string }>;
  nonprofitNoteHtml: string;
  chooseTierTitle?: string;
  chooseTierIntroHtml?: string;
  completePaymentTitle?: string;
}

export function PayDuesClient({
  initialTier,
  widgets,
  tiers,
  blockedTiers,
  commitments,
  commitmentValues,
  saveCommitmentsAction,
  nonprofitNoteHtml,
  chooseTierTitle = "Choose Your Tier",
  chooseTierIntroHtml = "<p>Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.</p>",
  completePaymentTitle = "Complete Payment",
}: PayDuesClientProps) {
  const router = useRouter();
  const [selectedTier, setSelectedTier] = useState<DuesTier | null>(initialTier);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Re-sync local selection to the server's truth after router.refresh()
  // (e.g. when CommitmentsForm save changes which tier is `effectiveSelectedTier`).
  // Guarded by !isPending so an in-flight optimistic update isn't clobbered.
  useEffect(() => {
    if (!isPending) setSelectedTier(initialTier);
  }, [initialTier, isPending]);
  // F5: track in-flight commitments save so the tier picker is locked while
  // the member is saving commitments (and vice-versa via `disabled` below).
  const [commitmentsSaving, setCommitmentsSaving] = useState(false);
  const pickerDisabled = isPending || commitmentsSaving;

  const widgetId = useMemo(() => {
    const tierKey = getDuesTierKey(selectedTier);
    return resolveWidgetId(widgets, "dues", tierKey);
  }, [selectedTier, widgets]);

  const handleSelect = (tier: DuesTier) => {
    const previousTier = selectedTier;
    // Optimistic select so the UI feels snappy; revert + surface error on save failure.
    setSelectedTier(tier);
    setSaveError(null);
    startTransition(async () => {
      const result = await saveDuesTier(tier);
      if (result?.error) {
        setSelectedTier(previousTier);
        setSaveError(result.error);
      }
    });
  };

  return (
    <>
      {commitments.length > 0 && (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">Your Commitments</h2>
            <p className="text-base-content/60 text-sm">These help your camp confirm which tiers you qualify for.</p>
            <div className="mt-4">
              <CommitmentsForm
                variant="inline"
                commitments={commitments}
                initialValues={commitmentValues}
                saveAction={saveCommitmentsAction}
                onSaved={() => router.refresh()}
                onSavingChange={(saving) => {
                  setCommitmentsSaving(saving);
                  // Clear any stale tier-save error when a commitments save starts —
                  // otherwise the old error sits next to the new loading indicator.
                  if (saving) setSaveError(null);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Tier Selector */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">{chooseTierTitle}</h2>
          <RichText html={chooseTierIntroHtml} className="text-base-content/60 text-sm" />
          <div className="relative mt-4">
            <DuesTierSelector
              selectedTier={selectedTier}
              onSelect={handleSelect}
              disabled={pickerDisabled}
              tiers={tiers}
              blockedTiers={blockedTiers}
            />
            {saveError && (
              <div className="alert alert-error mt-4" role="alert">
                <span>{saveError}</span>
              </div>
            )}
            {pickerDisabled && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-base-100/50">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Payment Widget — keyed by widgetId so it only remounts when the resolved ID changes */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">{completePaymentTitle}</h2>
          <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
          <GivebutterWidget key={widgetId} widgetId={widgetId} />
        </div>
      </div>
    </>
  );
}
