interface WizardNavigationProps {
  currentStep: number;
  totalSteps: number;
  onBack: () => void;
  onNext: () => void;
  isSubmitting: boolean;
}

export function WizardNavigation({ currentStep, totalSteps, onBack, onNext, isSubmitting }: WizardNavigationProps) {
  const isLastStep = currentStep === totalSteps - 1;

  return (
    <div className="flex justify-between pt-6">
      {currentStep > 0 ? (
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
      ) : (
        <div />
      )}
      <button type="button" className="btn btn-primary" onClick={onNext} disabled={isSubmitting}>
        {isLastStep ? (
          isSubmitting ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              Submitting...
            </>
          ) : (
            "Submit Application"
          )
        ) : (
          "Continue"
        )}
      </button>
    </div>
  );
}
