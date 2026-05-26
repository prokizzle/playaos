import type { HTMLAttributes, ReactNode } from "react";

export interface StepIndicatorProps extends HTMLAttributes<HTMLDivElement> {
  steps: readonly ReactNode[];
  currentStep: number;
}

export function StepIndicator({ steps, currentStep, ...rest }: StepIndicatorProps) {
  return (
    <div {...rest}>
      {steps.map((step, index) => {
        const stepNumber = index + 1;
        const isActive = stepNumber === currentStep;
        const isCompleted = stepNumber < currentStep;

        return (
          <div
            key={`${stepNumber}-${String(step)}`}
            data-testid={`step-${stepNumber}`}
            data-step={stepNumber}
            data-active={String(isActive)}
            data-completed={String(isCompleted)}
          >
            <span data-step-indicator-marker>{isCompleted ? "✓" : stepNumber}</span>
            <span data-step-indicator-label>{step}</span>
          </div>
        );
      })}
    </div>
  );
}
