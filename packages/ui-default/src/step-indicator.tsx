import { StepIndicator as HeadlessStepIndicator, type StepIndicatorProps } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type { StepIndicatorProps } from "@playaos/ui";

export function StepIndicator({ className, ...props }: StepIndicatorProps) {
  return (
    <HeadlessStepIndicator
      className={cn(
        "mb-8 flex items-center justify-center gap-2 sm:gap-4",
        "[&>[data-step]]:flex [&>[data-step]]:items-center [&>[data-step]]:gap-2",
        "[&_[data-step-indicator-marker]]:flex [&_[data-step-indicator-marker]]:h-8 [&_[data-step-indicator-marker]]:w-8 [&_[data-step-indicator-marker]]:items-center [&_[data-step-indicator-marker]]:justify-center [&_[data-step-indicator-marker]]:rounded-full [&_[data-step-indicator-marker]]:bg-base-300 [&_[data-step-indicator-marker]]:font-semibold [&_[data-step-indicator-marker]]:text-sm",
        "[&_[data-step-indicator-label]]:sr-only [&_[data-step-indicator-label]]:text-sm sm:[&_[data-step-indicator-label]]:not-sr-only sm:[&_[data-step-indicator-label]]:inline",
        "[&>[data-active='true']_[data-step-indicator-marker]]:bg-primary [&>[data-active='true']_[data-step-indicator-marker]]:text-primary-content",
        "[&>[data-completed='true']_[data-step-indicator-marker]]:bg-success [&>[data-completed='true']_[data-step-indicator-marker]]:text-success-content",
        "[&>[data-active='true']_[data-step-indicator-label]]:font-semibold",
        className,
      )}
      {...props}
    />
  );
}
