"use client";

interface PayDuesNavigationProps {
  currentStep: number;
  canAdvance: boolean;
  onBack: () => void;
  onNext: () => void;
}

const LAST_STEP = 2;

export function PayDuesNavigation({ currentStep, canAdvance, onBack, onNext }: PayDuesNavigationProps) {
  const showBack = currentStep > 0;
  const showNext = currentStep < LAST_STEP;

  return (
    <div className="flex justify-between pt-6">
      {showBack ? (
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
      ) : (
        <div />
      )}
      {showNext ? (
        <button type="button" className="btn btn-primary" onClick={onNext} disabled={!canAdvance}>
          Continue
        </button>
      ) : (
        <div />
      )}
    </div>
  );
}
