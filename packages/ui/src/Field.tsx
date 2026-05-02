import type { ReactNode } from "react";

export interface FieldProps {
  /**
   * Required. Wires the label to the input via `htmlFor` ↔ input `id` so
   * screen readers and click-target semantics work. Optional would let
   * consumers ship orphaned labels that fail WCAG 1.3.1 / 4.1.2.
   */
  htmlFor: string;
  /** Visible legend text (renders as a label associated with the input). */
  label: ReactNode;
  /** Helper text rendered below the input when no error is present. */
  helper?: ReactNode;
  /** Error message rendered below the input. When set, takes precedence over `helper`. */
  error?: ReactNode;
  /** className for the outer fieldset element. */
  className?: string;
  /** className for the legend label element. */
  legendClassName?: string;
  /** className applied to the helper/error message paragraph. */
  messageClassName?: string;
  children: ReactNode;
}

/**
 * Returns the stable id of the helper/error message paragraph for a field.
 * Use this from the consuming input to wire `aria-describedby` so AT
 * announces the message when the input is focused:
 *
 * ```tsx
 * const id = "title";
 * const messageId = fieldMessageId(id);
 * <Field htmlFor={id} label="Title" error={titleError}>
 *   <Input id={id} aria-describedby={titleError ? messageId : undefined} />
 * </Field>
 * ```
 *
 * Children are opaque ReactNodes, so `Field` can't reliably clone the input
 * to inject `aria-describedby` (forwardRef'd children + arbitrary nesting
 * make `cloneElement` fragile). Exposing the id by convention is the
 * cheapest way to give consumers a stable hook without sacrificing
 * composition flexibility.
 */
export function fieldMessageId(htmlFor: string): string {
  return `${htmlFor}-message`;
}

/**
 * Headless form field — fieldset + legend label + the input + optional
 * helper/error message. Owns no styling; downstream layers paint it.
 *
 * The legend is the user-visible label and `htmlFor` should match the id of
 * the contained input. We use a `<label>` inside the fieldset (not the
 * native `<legend>` element) because:
 *   1. DaisyUI's `fieldset-legend` style targets a `<label>` to match the
 *      portal's existing pattern
 *   2. `<legend>` has weird stacking-context interactions inside grids
 *
 * Choosing helper-vs-error: when `error` is set it replaces helper output
 * entirely so the user can't see stale guidance below a validation message.
 *
 * The message paragraph receives a stable id derived from `htmlFor` (see
 * `fieldMessageId`) so consumers can wire `aria-describedby` on their input.
 */
export function Field({
  htmlFor,
  label,
  helper,
  error,
  className,
  legendClassName,
  messageClassName,
  children,
}: FieldProps) {
  const message = error ?? helper;
  return (
    <fieldset className={className}>
      <label className={legendClassName} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {message != null && (
        <p id={fieldMessageId(htmlFor)} className={messageClassName}>
          {message}
        </p>
      )}
    </fieldset>
  );
}
