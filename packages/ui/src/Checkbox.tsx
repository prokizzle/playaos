import { forwardRef, type InputHTMLAttributes, type ReactNode, useId } from "react";

export type CheckboxSize = "sm" | "md" | "lg";
export type CheckboxVariant = "default" | "warning" | "success" | "error";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  /** Visible label rendered next to the checkbox. */
  label: ReactNode;
  /** Optional helper text rendered below the row. Linked to the input via aria-describedby. */
  description?: ReactNode;
  /** Sizing hint. Headless ignores it; styled layers map it to classes. */
  size?: CheckboxSize;
  /** Color variant. Headless ignores it; styled layers map it to classes. */
  variant?: CheckboxVariant;
  /** className applied to the outer wrapper `<div>`. */
  wrapperClassName?: string;
  /** className applied to the `<label>` wrapping the input + text. */
  labelClassName?: string;
  /** className applied to the `<span>` around the label text. */
  textClassName?: string;
  /** className applied to the description `<p>` below the row. */
  descriptionClassName?: string;
}

/**
 * Headless checkbox with inline label. The wrapper `<label>` strategy
 * makes the entire row clickable — the input is a child of its label,
 * so no `htmlFor` plumbing is needed for the row to work as a hit target.
 *
 * Renders `<div><label><input/><span>{label}</span></label>{description}</div>`.
 * Slot classNames let styled layers (`@playaos/ui-default`, `@playaos/ui-kit`)
 * inject layout/typography defaults without forcing per-instance overrides.
 *
 * The wrapper is a `<div>` (not `<fieldset>`) so a single checkbox doesn't
 * create an unnamed `group` landmark in the a11y tree — `<fieldset>` is for
 * grouping related inputs (e.g. radio sets), not for a lone checkbox.
 *
 * Why a separate primitive (not Field + a raw input): Field is for stacked
 * label-on-top form fields. Checkboxes are inline (label *next to* the box).
 * Wedging them into Field distorts both APIs.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  {
    label,
    description,
    // Hint props are consumed by styled layers; the headless layer accepts
    // and ignores them so consumers can target the headless export directly
    // without TS errors.
    size: _size,
    variant: _variant,
    wrapperClassName,
    labelClassName,
    textClassName,
    descriptionClassName,
    className,
    id,
    ...rest
  },
  ref,
) {
  const reactId = useId();
  const inputId = id ?? reactId;
  const descriptionId = description != null ? `${inputId}-description` : undefined;

  // Merge consumer-provided `aria-describedby` with the internal description
  // id so a consumer that wires their own help text doesn't silently drop
  // our description association (or vice versa).
  const consumerAriaDescribedBy = rest["aria-describedby"];
  const mergedAriaDescribedBy = [consumerAriaDescribedBy, descriptionId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={wrapperClassName}>
      <label className={labelClassName}>
        <input
          ref={ref}
          type="checkbox"
          id={inputId}
          className={className}
          {...rest}
          aria-describedby={mergedAriaDescribedBy}
        />
        <span className={textClassName}>{label}</span>
      </label>
      {description != null && (
        <p id={descriptionId} className={descriptionClassName}>
          {description}
        </p>
      )}
    </div>
  );
});
