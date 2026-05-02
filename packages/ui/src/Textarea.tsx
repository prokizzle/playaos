import { forwardRef, type TextareaHTMLAttributes } from "react";

export type TextareaSize = "sm" | "md" | "lg";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Sizing hint. The headless layer ignores it; downstream layers map it to class strings. */
  textareaSize?: TextareaSize;
  /**
   * Whether to apply DaisyUI's `textarea-bordered` outline. Defaults to `true`
   * to match the portal's existing visual. Set `false` for borderless variants.
   * Hint only — the headless layer ignores it.
   */
  bordered?: boolean;
}

/**
 * Headless textarea. Just `<textarea>` with forwardRef and `textareaSize` /
 * `bordered` passthrough hints. No styling decisions live here.
 *
 * Mirrors `Input`'s API surface so consumers don't need to learn a second
 * mental model — the only differences are the rendered tag and the
 * `rows` HTML attribute (which `<textarea>` accepts natively).
 *
 * Pairs with `Field`: pass an `id` and use the same value as `Field`'s
 * `htmlFor` to wire the label.
 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  // Hint props are consumed by styled layers; the headless layer accepts
  // and ignores them so consumers can target the headless export directly
  // without TS errors.
  { textareaSize: _textareaSize, bordered: _bordered, ...rest },
  ref,
) {
  return <textarea ref={ref} {...rest} />;
});
