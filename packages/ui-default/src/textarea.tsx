import { forwardRef } from "react";

import { Textarea as HeadlessTextarea, type TextareaProps, type TextareaSize } from "@playaos/ui";

import { cn } from "./lib/cn.js";

const SIZE_CLASS: Record<TextareaSize, string> = {
  sm: "textarea-sm",
  md: "",
  lg: "textarea-lg",
};

export type { TextareaProps, TextareaSize } from "@playaos/ui";

/**
 * DaisyUI-styled textarea. Default base classes match the portal's existing
 * pattern (`textarea textarea-bordered w-full bg-base-200`) so a drop-in
 * replacement renders pixel-identically. Set `bordered={false}` to drop
 * the outline; override per-instance via className when the layout needs
 * a different width or surface color.
 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { textareaSize = "md", bordered = true, className, ...rest },
  ref,
) {
  return (
    <HeadlessTextarea
      ref={ref}
      textareaSize={textareaSize}
      bordered={bordered}
      className={cn(
        "textarea w-full bg-base-200",
        bordered && "textarea-bordered",
        SIZE_CLASS[textareaSize],
        className,
      )}
      {...rest}
    />
  );
});
