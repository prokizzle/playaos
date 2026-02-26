"use client";

import clsx from "clsx";

const STEP_LABELS = ["Overview", "Choose Tier", "Pay"] as const;

interface PayDuesStepsProps {
  currentStep: number;
  onStepClick: (step: number) => void;
}

export function PayDuesSteps({ currentStep, onStepClick }: PayDuesStepsProps) {
  return (
    <ul className="steps steps-horizontal w-full">
      {STEP_LABELS.map((label, idx) => {
        const isComplete = idx < currentStep;
        const isCurrent = idx === currentStep;

        return (
          <li
            key={label}
            className={clsx("step", (isComplete || isCurrent) && "step-primary")}
            data-content={isComplete ? "\u2713" : String(idx + 1)}
          >
            {isComplete ? (
              <button type="button" className="text-xs hover:underline" onClick={() => onStepClick(idx)}>
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{idx + 1}</span>
              </button>
            ) : (
              <>
                <span className="hidden text-xs sm:inline">{label}</span>
                <span className="text-xs sm:hidden">{idx + 1}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
