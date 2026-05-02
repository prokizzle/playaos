import { forwardRef, type InputHTMLAttributes } from "react";

export type InputSize = "sm" | "md";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  /** Sizing hint. The headless layer ignores it; downstream layers map it to class strings. */
  inputSize?: InputSize;
}

/**
 * Headless text/date/checkbox input. Just `<input>` with forwardRef and
 * an `inputSize` passthrough hint. No styling decisions live here.
 *
 * `size` would clash with the native HTML attribute, so the prop is
 * `inputSize` instead.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ inputSize: _inputSize, ...rest }, ref) {
  return <input ref={ref} {...rest} />;
});
