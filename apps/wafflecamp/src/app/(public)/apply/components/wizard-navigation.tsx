import type { ReactElement } from "react";

interface WizardNavigationProps {
  currentStep: number;
  totalSteps: number;
  onBack: () => void;
  onNext: () => void;
  isSubmitting: boolean;
  isNavigating?: boolean;
  validationErrorCount?: number;
}

function getValidationMessage(validationErrorCount: number): string | null {
  if (validationErrorCount <= 0) {
    return null;
  }

  if (validationErrorCount === 1) {
    return "Fix the highlighted field before continuing.";
  }

  return `Fix ${validationErrorCount} highlighted fields before continuing.`;
}

export function WizardNavigation({
  currentStep,
  totalSteps,
  onBack,
  onNext,
  isSubmitting,
  isNavigating = false,
  validationErrorCount = 0,
}: WizardNavigationProps): ReactElement {
  const isLastStep = currentStep === totalSteps - 1;
  const isBusy = isSubmitting || isNavigating;
  const validationMessage = getValidationMessage(validationErrorCount);

  return (
    <div className="space-y-3 pt-6">
      {validationMessage && (
        <p role="alert" className="rounded-lg bg-error/10 px-3 py-2 text-error text-sm">
          {validationMessage}
        </p>
      )}

      <div className="flex justify-between">
        {currentStep > 0 ? (
          <button type="button" className="btn btn-ghost" onClick={onBack} disabled={isBusy}>
            Back
          </button>
        ) : (
          <div />
        )}
        <button type="button" className="btn btn-primary" onClick={onNext} disabled={isBusy}>
          {isBusy ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              {isLastStep ? "Submitting..." : "Continuing..."}
            </>
          ) : isLastStep ? (
            "Submit Application"
          ) : (
            "Continue"
          )}
        </button>
      </div>
    </div>
  );
}
