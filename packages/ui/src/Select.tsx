import { forwardRef, type SelectHTMLAttributes } from "react";

export type SelectSize = "sm" | "md";

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  /** Sizing hint. The headless layer ignores it; downstream layers map it to class strings. */
  selectSize?: SelectSize;
  /**
   * Native HTML `size` attribute (visible row count for multi-select /
   * listbox rendering). Renamed because `size` clashes with the styling
   * `selectSize` prop. Most uses are single-row selects and don't need this;
   * set it only when rendering a multi-select listbox.
   */
  nativeSize?: number;
}

/**
 * Headless select. Just `<select>` with forwardRef + a `selectSize` styling
 * hint and a `nativeSize` passthrough for the native HTML `size` attribute.
 * Children are the options — caller responsibility.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { selectSize: _selectSize, nativeSize, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} size={nativeSize} {...rest}>
      {children}
    </select>
  );
});
