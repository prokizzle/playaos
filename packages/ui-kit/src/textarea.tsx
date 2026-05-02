import { forwardRef } from "react";

import { Textarea as DefaultTextarea, type TextareaProps } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { TextareaProps, TextareaSize } from "@playaos/ui-default";

/**
 * PlayaOS-branded textarea. Mirrors the kit's `Input` brand layer:
 * the default layer already applies DaisyUI's `textarea textarea-bordered
 * bg-base-200` which inherits the consumer's theme; the brand override
 * only kicks in on keyboard focus (`focus-visible`) to use the PlayaOS
 * ring color. Mouse-click focus does NOT trigger the ring — matches WCAG
 * focus-indication guidance and avoids the "ring on click" pattern.
 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ className, ...rest }, ref) {
  return (
    <DefaultTextarea
      ref={ref}
      className={cn(
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--playaos-color-ring)] focus-visible:ring-offset-1",
        className,
      )}
      {...rest}
    />
  );
});
