"use client";

import { useMemo } from "react";

import { useRouter } from "next/navigation";

import type { WidgetConfig } from "@playa-os/portal-data/contracts";

import { type CommitmentDef, CommitmentsForm } from "@/components/commitments/commitments-form";
import { DuesTierSelector } from "@/components/payments/dues-tier-selector";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { RichText } from "@/components/richtext-html";
import type { DuesTier, DuesTierInfo } from "@/lib/content";

import { selectDuesWidgetId } from "./select-dues-widget-id";
import { useDuesTierSelection } from "./use-dues-tier-selection";

interface PayDuesClientProps {
  initialTier: DuesTier | null;
  widgets: WidgetConfig[];
  givebutterAccountId: string | null;
  tiers: DuesTierInfo[];
  /** Tier id → blocking reasons. Tiers not in the map are eligible. T4 wires
   *  this into <DuesTierSelector>; this slice only passes it through. */
  blockedTiers: Record<string, { reasons: string[] }>;
  commitments: CommitmentDef[];
  commitmentValues: Record<string, number | boolean>;
  /** `saveDuesTier` bound by the page to the scope it rendered. */
  saveDuesTierAction: (tier: DuesTier) => Promise<{ error?: string } | undefined>;
  saveCommitmentsAction: (values: Record<string, number | boolean>) => Promise<{ success: boolean; error?: string }>;
  nonprofitNoteHtml: string;
  chooseTierTitle?: string;
  chooseTierIntroHtml?: string;
  completePaymentTitle?: string;
}

export function PayDuesClient({
  initialTier,
  widgets,
  givebutterAccountId,
  tiers,
  blockedTiers,
  commitments,
  commitmentValues,
  saveDuesTierAction,
  saveCommitmentsAction,
  nonprofitNoteHtml,
  chooseTierTitle = "Choose Your Tier",
  chooseTierIntroHtml = "<p>Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.</p>",
  completePaymentTitle = "Complete Payment",
}: PayDuesClientProps) {
  const router = useRouter();
  const { selectedTier, handleSelect, saveError, pickerDisabled, handleCommitmentsSavingChange } = useDuesTierSelection(
    initialTier,
    saveDuesTierAction,
  );

  const widgetId = useMemo(() => selectDuesWidgetId(widgets, selectedTier), [widgets, selectedTier]);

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
                onSavingChange={handleCommitmentsSavingChange}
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

      {/* Payment Widget — keyed by widgetId so it only remounts when the resolved ID changes.
          Requires an explicit tier selection (PLA-218). */}
      {widgetId ? (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">{completePaymentTitle}</h2>
            <RichText html={nonprofitNoteHtml} className="mb-4 text-base-content/60 text-sm" />
            <GivebutterWidget key={widgetId} widgetId={widgetId} accountId={givebutterAccountId} />
          </div>
        </div>
      ) : tiers.length > 0 ? (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">{completePaymentTitle}</h2>
            <p className="text-base-content/60 text-sm">
              {selectedTier
                ? "Payment for this tier is not configured yet. Contact camp leadership for help completing your dues."
                : "Select a tier above to continue to payment."}
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
