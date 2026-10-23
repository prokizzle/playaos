"use client";

import { useCallback, useState } from "react";

import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";

import type { PayDuesBlocksAppData } from "./blocks/pay-dues-blocks-data";
import { PayDuesPendingBanner } from "./blocks/pay-dues-pending-banner";
import { PAID_BLOCKS, PayDuesSections } from "./blocks/pay-dues-sections";
import { PayDuesNavigation } from "./components/pay-dues-navigation";
import { PayDuesSteps } from "./components/pay-dues-steps";
import { PayDuesSuccess } from "./components/pay-dues-success";
import { usePaymentSuccess } from "./hooks/use-payment-success";
import { usePayDuesTier } from "./pay-dues-tier-store";

const TOTAL_STEPS = 3;

interface PayDuesWizardProps {
  /** Per-step sections (from separate Storyblok stories). */
  step0Sections?: PayDuesBlok[] | null;
  step1Sections?: PayDuesBlok[] | null;
  step2Sections?: PayDuesBlok[] | null;
  /** Legacy: single story with all sections + step filtering. */
  sections?: PayDuesBlok[];
  appData: PayDuesBlocksAppData;
}

export function PayDuesWizard({ step0Sections, step1Sections, step2Sections, sections, appData }: PayDuesWizardProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const { selectedTier } = usePayDuesTier();
  const year = new Date().getFullYear();
  const { paid: justPaid, paidCategories } = usePaymentSuccess(appData.userId, year);

  const canAdvance = currentStep === 0 || (currentStep === 1 && selectedTier !== null);

  const handleBack = useCallback(() => {
    setCurrentStep((s) => Math.max(0, s - 1));
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const handleNext = useCallback(() => {
    if (!canAdvance) return;
    setCurrentStep((s) => Math.min(TOTAL_STEPS - 1, s + 1));
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [canAdvance]);

  const handleStepClick = useCallback((step: number) => {
    setCurrentStep(step);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  // Determine which sections to render for the current step.
  // Prefer per-step sections (from separate stories); fall back to legacy single-story + step filtering.
  const hasStepStories =
    (step0Sections?.length ?? 0) > 0 || (step1Sections?.length ?? 0) > 0 || (step2Sections?.length ?? 0) > 0;
  const stepSectionsMap: Record<number, PayDuesBlok[] | null | undefined> = {
    0: step0Sections,
    1: step1Sections,
    2: step2Sections,
  };

  // Combine all sections for paid-state filtering
  const allSections = hasStepStories
    ? [...(step0Sections ?? []), ...(step1Sections ?? []), ...(step2Sections ?? [])]
    : (sections ?? []);

  // Already-paid members see a simple confirmation — no wizard
  if (appData.hasPaidBaseDues) {
    const paidSections = allSections.filter((blok) => PAID_BLOCKS.includes(blok.component));
    return (
      <div className="mx-auto max-w-3xl space-y-8">
        <PayDuesSections sections={paidSections} appData={appData} />
      </div>
    );
  }

  // Payment just completed via Realtime — show success screen
  if (justPaid) {
    return <PayDuesSuccess tierId={selectedTier} paidCategories={paidCategories} />;
  }

  // A payment is in-flight (e.g. unsettled ACH). Surface it and suppress the
  // checkout so the member doesn't pay again while it clears.
  if (appData.pendingPayment) {
    return (
      <div className="mx-auto max-w-3xl space-y-8">
        <PayDuesPendingBanner
          amount={appData.pendingPayment.amount}
          paymentMethod={appData.pendingPayment.paymentMethod}
        />
      </div>
    );
  }

  // Current step's sections
  const currentSections = hasStepStories ? (stepSectionsMap[currentStep] ?? []) : (sections ?? []);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PayDuesSteps currentStep={currentStep} onStepClick={handleStepClick} />
      <PayDuesSections sections={currentSections} appData={appData} step={hasStepStories ? undefined : currentStep} />
      <PayDuesNavigation currentStep={currentStep} canAdvance={canAdvance} onBack={handleBack} onNext={handleNext} />
    </div>
  );
}
