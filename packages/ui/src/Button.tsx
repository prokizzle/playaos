import {
  type ButtonHTMLAttributes,
  cloneElement,
  forwardRef,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "outline" | "error" | "warning" | "info" | "success";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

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
  /** Render the single child as the interactive element while preserving button semantics/classes. */
  asChild?: boolean;
}

type SlottedChildProps = {
  className?: string;
  children?: ReactNode;
  disabled?: boolean;
  href?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  tabIndex?: number;
  "aria-busy"?: boolean;
  "aria-disabled"?: boolean;
  "data-disabled"?: string;
  type?: ButtonHTMLAttributes<HTMLButtonElement>["type"];
};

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
  { variant: _variant, size: _size, loading, loadingLabel, disabled, children, type = "button", asChild, ...rest },
  ref,
) {
  const content = loading && loadingLabel !== undefined ? loadingLabel : children;
  const isDisabled = disabled || loading;

  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<SlottedChildProps>;
    const childProps = child.props;
    const { onClick, ...slotRest } = rest;
    const parentOnClick = onClick as ((event: MouseEvent<HTMLElement>) => void) | undefined;
    // Only attach an onClick when there's actually behavior to wire: a handler
    // from either side, or a disabled state we must intercept. Injecting a
    // function unconditionally breaks `asChild` in Server Components — a
    // server-rendered Link/anchor would carry a non-serializable onClick and
    // throw at the RSC boundary. A plain navigational child stays untouched.
    const needsClickHandler = isDisabled || parentOnClick != null || childProps.onClick != null;
    const mergedOnClick = (event: MouseEvent<HTMLElement>) => {
      if (isDisabled) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      childProps.onClick?.(event);
      if (!event.defaultPrevented) {
        parentOnClick?.(event);
      }
    };

    return cloneElement(child, {
      ...slotRest,
      ...(child.type === "button" ? { disabled: isDisabled } : {}),
      className: [slotRest.className, childProps.className].filter(Boolean).join(" ") || undefined,
      "aria-busy": loading || undefined,
      "aria-disabled": isDisabled || undefined,
      "data-disabled": isDisabled ? "" : undefined,
      ...(needsClickHandler ? { onClick: mergedOnClick } : {}),
      tabIndex: isDisabled ? -1 : childProps.tabIndex,
      children: loading && loadingLabel !== undefined ? loadingLabel : childProps.children,
    });
  }

  return (
    <button ref={ref} type={type} disabled={isDisabled} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
});
