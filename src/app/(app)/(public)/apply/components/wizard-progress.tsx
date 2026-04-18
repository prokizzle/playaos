"use client";

import clsx from "clsx";

interface WizardProgressProps {
  currentStep: number;
  totalSteps: number;
  saveStatus?: "idle" | "saving" | "saved" | "error";
}

const steps = [
  { name: "About Camp", icon: "1" },
  { name: "Contact", icon: "2" },
  { name: "Connection", icon: "3" },
  { name: "Logistics", icon: "4" },
  { name: "Participation", icon: "5" },
  { name: "About You", icon: "6" },
];

export function WizardProgress({ currentStep, totalSteps, saveStatus }: WizardProgressProps) {
  return (
    <div className="relative">
      {/* Steps indicator */}
      <ul className="steps steps-horizontal w-full">
        {steps.slice(0, totalSteps).map((step, idx) => {
          const stepNum = idx;
          const isComplete = stepNum < currentStep;
          const isCurrent = stepNum === currentStep;

          return (
            <li
              key={step.name}
              className={clsx("step", (isComplete || isCurrent) && "step-primary")}
              data-content={isComplete ? "✓" : step.icon}
            >
              <span className="hidden text-xs sm:inline">{step.name}</span>
              <span className="text-xs sm:hidden">{step.icon}</span>
            </li>
          );
        })}
      </ul>

      {/* Auto-save indicator - uses opacity, no layout shift */}
      <div
        className={clsx(
          "absolute -bottom-6 left-1/2 -translate-x-1/2 text-xs transition-opacity duration-300",
          saveStatus === "idle" ? "opacity-0" : "opacity-100",
        )}
      >
        {saveStatus === "saving" && (
          <span className="flex items-center gap-1 text-base-content/60">
            <span className="loading loading-spinner loading-xs" />
            Saving...
          </span>
        )}
        {saveStatus === "saved" && <span className="text-success">Draft saved</span>}
        {saveStatus === "error" && <span className="text-error">Failed to save</span>}
      </div>
    </div>
  );
}
