import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

interface StepIndicatorProps {
  steps: readonly string[];
  currentStep: number; // 1-indexed
}

export function StepIndicator({ steps, currentStep }: StepIndicatorProps) {
  return (
    <div className="mb-8 flex items-center justify-center gap-2">
      {steps.map((label, i) => {
        const stepNum = i + 1;
        const isActive = stepNum === currentStep;
        const isCompleted = stepNum < currentStep;

        return (
          <div
            key={label}
            data-step={stepNum}
            data-active={String(isActive)}
            data-completed={String(isCompleted)}
            className="flex items-center gap-2"
          >
            <div
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full font-semibold text-sm",
                isActive && "bg-primary text-primary-content",
                isCompleted && "bg-success text-success-content",
                !isActive && !isCompleted && "bg-base-300 text-base-content/40",
              )}
            >
              {isCompleted ? <Check className="h-4 w-4" /> : stepNum}
            </div>
            <span
              className={cn(
                "hidden text-sm sm:inline",
                isActive && "font-semibold text-base-content",
                isCompleted && "text-base-content/70",
                !isActive && !isCompleted && "text-base-content/40",
              )}
            >
              {label}
            </span>
            {i < steps.length - 1 && <div className="mx-2 hidden h-px w-8 bg-base-300 sm:block" />}
          </div>
        );
      })}
    </div>
  );
}
