import { useEffect, useState, useTransition } from "react";

import type { DuesTier } from "@/lib/content";

type SaveDuesTierResult = { error?: string } | undefined;

/**
 * Encapsulates the dues tier-selection state machine for `PayDuesClient`:
 * optimistic select + save transition (with revert-on-error), re-sync to the
 * server's truth after `router.refresh()`, and the commitments-saving lock that
 * disables the tier picker. Client-only — relies on React hooks, so it must be
 * imported by a `"use client"` component.
 */
export function useDuesTierSelection(
  initialTier: DuesTier | null,
  saveDuesTier: (tier: DuesTier) => Promise<SaveDuesTierResult>,
) {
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

  const handleCommitmentsSavingChange = (saving: boolean) => {
    setCommitmentsSaving(saving);
    // Clear any stale tier-save error when a commitments save starts —
    // otherwise the old error sits next to the new loading indicator.
    if (saving) setSaveError(null);
  };

  return {
    selectedTier,
    handleSelect,
    saveError,
    pickerDisabled,
    handleCommitmentsSavingChange,
  };
}
