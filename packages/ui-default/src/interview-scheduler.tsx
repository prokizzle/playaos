import {
  InterviewScheduler as HeadlessInterviewScheduler,
  type InterviewSchedulerClassNames,
  type InterviewSchedulerProps,
} from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type {
  InterviewSchedulerClassNames,
  InterviewSchedulerExistingBooking,
  InterviewSchedulerInterviewer,
  InterviewSchedulerProps,
  InterviewSchedulerResult,
  InterviewSchedulerScheduleInput,
} from "@playaos/ui";

const DEFAULT_CLASSES: InterviewSchedulerClassNames = {
  root: "space-y-4",
  fieldset: "rounded-lg border border-base-300 bg-base-100 p-4",
  legend: "px-2 font-semibold text-base-content text-sm",
  label: "label-text mb-1 block font-medium",
  select: "select select-bordered w-full bg-base-200",
  input: "input input-bordered w-full bg-base-200",
  helper: "mt-1 text-sm text-base-content/70",
  error: "mt-2 text-sm text-error",
  actions: "mt-2 flex gap-2",
  submitButton: "btn btn-primary flex-1",
  cancelButton: "btn btn-ghost",
  banner: "rounded border border-warning/20 bg-warning/10 p-3 text-sm text-warning-content",
};

/**
 * DaisyUI-default interview scheduler. Inherits headless behavior from
 * `@playaos/ui`; supplies DaisyUI class strings via the `classNames` slot
 * props. Per-slot overrides from the consumer compose on top of defaults.
 */
export function InterviewScheduler({ classNames, ...rest }: InterviewSchedulerProps) {
  const merged: InterviewSchedulerClassNames = {
    root: cn(DEFAULT_CLASSES.root, classNames?.root),
    fieldset: cn(DEFAULT_CLASSES.fieldset, classNames?.fieldset),
    legend: cn(DEFAULT_CLASSES.legend, classNames?.legend),
    label: cn(DEFAULT_CLASSES.label, classNames?.label),
    select: cn(DEFAULT_CLASSES.select, classNames?.select),
    input: cn(DEFAULT_CLASSES.input, classNames?.input),
    helper: cn(DEFAULT_CLASSES.helper, classNames?.helper),
    error: cn(DEFAULT_CLASSES.error, classNames?.error),
    actions: cn(DEFAULT_CLASSES.actions, classNames?.actions),
    submitButton: cn(DEFAULT_CLASSES.submitButton, classNames?.submitButton),
    cancelButton: cn(DEFAULT_CLASSES.cancelButton, classNames?.cancelButton),
    banner: cn(DEFAULT_CLASSES.banner, classNames?.banner),
  };
  return <HeadlessInterviewScheduler classNames={merged} {...rest} />;
}
