import { InterviewScheduler as DefaultInterviewScheduler, type InterviewSchedulerProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type {
  InterviewSchedulerClassNames,
  InterviewSchedulerExistingBooking,
  InterviewSchedulerInterviewer,
  InterviewSchedulerProps,
  InterviewSchedulerResult,
  InterviewSchedulerScheduleInput,
} from "@playaos/ui-default";

/**
 * PlayaOS-branded interview scheduler. Inherits DaisyUI defaults from
 * `@playaos/ui-default`; overrides the destructive (error) token and the
 * submit-button color to PlayaOS brand tokens so themes don't remap them
 * unexpectedly.
 */
export function InterviewScheduler({ classNames, ...rest }: InterviewSchedulerProps) {
  const brandError = cn("text-[var(--playaos-color-destructive)]", classNames?.error);
  const brandSubmit = cn(
    "bg-[var(--playaos-color-primary)] text-[var(--playaos-color-primary-foreground)]",
    classNames?.submitButton,
  );
  return (
    <DefaultInterviewScheduler
      classNames={{
        ...classNames,
        error: brandError,
        submitButton: brandSubmit,
      }}
      {...rest}
    />
  );
}
