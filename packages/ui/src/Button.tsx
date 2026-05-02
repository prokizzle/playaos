import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from "react";

export type ButtonVariant = "primary" | "ghost" | "error" | "success";
export type ButtonSize = "xs" | "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual variant. Default-layer maps these to DaisyUI btn classes; brand layer overrides. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * When true, the button is disabled and `aria-busy="true"` is set so
   * assistive tech announces the in-flight state. The headless primitive
   * does NOT render a spinner — downstream layers can opt to add one via
   * className composition or wrapping. Use `loadingLabel` to swap the
   * text content during loading (e.g. "Save" → "Saving…").
   */
  loading?: boolean;
  /** Content rendered when loading=true. Defaults to children when not provided. */
  loadingLabel?: ReactNode;
}

/**
 * Headless button. The primitive does no styling — it only owns:
 * - the loading↔disabled coupling (loading implies disabled + aria-busy)
 * - the swap-children-for-loadingLabel behavior
 *
 * Variant/size are passthrough hints for downstream layers (ui-default,
 * ui-kit) to map into class strings. Keeping them out of the headless
 * className lets downstream layers compose freely without fighting the
 * parent's choices.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant: _variant, size: _size, loading, loadingLabel, disabled, children, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && loadingLabel !== undefined ? loadingLabel : children}
    </button>
  );
});
