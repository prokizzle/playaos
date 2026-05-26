import { Button } from "@playaos/ui-kit";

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
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      ) : (
        <div />
      )}
      <Button
        variant="primary"
        onClick={onNext}
        loading={isLastStep && isSubmitting}
        loadingLabel={
          <>
            <span className="loading loading-spinner loading-sm" />
            Submitting...
          </>
        }
      >
        {isLastStep ? "Submit Application" : "Continue"}
      </Button>
    </div>
  );
}
